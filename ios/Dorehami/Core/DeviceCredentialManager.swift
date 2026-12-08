import Foundation
import LocalAuthentication
import Security

/// کلید امضای P-256 مختص هر حساب؛ کلید خصوصی فقط در Secure Enclave می‌ماند.
struct DeviceProof {
    let signatureBase64: String
    let publicKeyBase64: String?
}

enum DeviceCredentialError: Error {
    case biometricUnavailable
    case keyCreationFailed
    case keyLookupFailed
    case publicKeyExportFailed
    case signingFailed
    case invalidChallenge
}

final class DeviceCredentialManager {
    private let username: String
    private let tag: Data

    init(username: String) {
        self.username = username.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        self.tag = Data(("ir.dorehami.device-signing.v1." + self.username).utf8)
    }

    private var enrolledKeyMarker: String {
        "ir.dorehami.device-key-enrolled." + username
    }

    var isMarkedEnrolled: Bool {
        UserDefaults.standard.bool(forKey: enrolledKeyMarker)
    }

    func markEnrolled(_ enrolled: Bool) {
        UserDefaults.standard.set(enrolled, forKey: enrolledKeyMarker)
    }

    /// Secure Enclave کلید غیرقابل‌استخراج می‌سازد؛ enrollment marker فقط پس از
    /// تأیید موفق ثبت کلید توسط سرور تنظیم می‌شود.
    func createKeyIfNeeded() throws {
        var lookup = keyQuery
        lookup[kSecReturnRef as String] = true
        var existing: CFTypeRef?
        let status = SecItemCopyMatching(lookup as CFDictionary, &existing)
        if status == errSecSuccess { return }
        guard status == errSecItemNotFound else { throw DeviceCredentialError.keyLookupFailed }

        var accessError: Unmanaged<CFError>?
        guard let access = SecAccessControlCreateWithFlags(
            kCFAllocatorDefault,
            kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
            [.privateKeyUsage, .biometryCurrentSet],
            &accessError
        ) else {
            throw DeviceCredentialError.keyCreationFailed
        }

        let privateAttributes: [String: Any] = [
            kSecAttrIsPermanent as String: true,
            kSecAttrApplicationTag as String: tag,
            kSecAttrAccessControl as String: access
        ]
        let attributes: [String: Any] = [
            kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
            kSecAttrKeySizeInBits as String: 256,
            kSecAttrTokenID as String: kSecAttrTokenIDSecureEnclave,
            kSecPrivateKeyAttrs as String: privateAttributes
        ]
        var keyError: Unmanaged<CFError>?
        guard SecKeyCreateRandomKey(attributes as CFDictionary, &keyError) != nil else {
            throw DeviceCredentialError.keyCreationFailed
        }
    }

    /// امضای challenge دقیق سرور با ECDSA-SHA256؛ خروجی DER با Base64 استاندارد
    /// و کلید عمومی در قالب X.509 SubjectPublicKeyInfo است.
    func sign(challengeBase64URL: String, includePublicKey: Bool) async throws -> DeviceProof {
        guard let challenge = Self.decodeBase64URL(challengeBase64URL), !challenge.isEmpty else {
            throw DeviceCredentialError.invalidChallenge
        }

        let context = LAContext()
        context.localizedReason = "برای تأیید امن هویت در دورهمی، Face ID یا Touch ID را تأیید کنید."
        var authError: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &authError) else {
            throw DeviceCredentialError.biometricUnavailable
        }

        let accepted = await withCheckedContinuation { continuation in
            context.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics,
                                   localizedReason: context.localizedReason) { success, _ in
                continuation.resume(returning: success)
            }
        }
        guard accepted else { throw DeviceCredentialError.biometricUnavailable }

        var query = keyQuery
        query[kSecReturnRef as String] = true
        query[kSecUseAuthenticationContext as String] = context
        query[kSecUseOperationPrompt as String] = context.localizedReason
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess,
              let privateKey = item as? SecKey else {
            throw DeviceCredentialError.keyLookupFailed
        }

        let algorithm: SecKeyAlgorithm = .ecdsaSignatureMessageX962SHA256
        guard SecKeyIsAlgorithmSupported(privateKey, .sign, algorithm) else {
            throw DeviceCredentialError.signingFailed
        }
        var signError: Unmanaged<CFError>?
        guard let signature = SecKeyCreateSignature(
            privateKey,
            algorithm,
            challenge as CFData,
            &signError
        ) as Data? else {
            throw DeviceCredentialError.signingFailed
        }

        let publicKey: String?
        if includePublicKey {
            guard let key = SecKeyCopyPublicKey(privateKey) else {
                throw DeviceCredentialError.publicKeyExportFailed
            }
            var exportError: Unmanaged<CFError>?
            guard let raw = SecKeyCopyExternalRepresentation(key, &exportError) as Data?,
                  raw.count == 65 else {
                throw DeviceCredentialError.publicKeyExportFailed
            }
            // SubjectPublicKeyInfo DER prefix for id-ecPublicKey / prime256v1.
            let spkiPrefix = Data([
                0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2A, 0x86, 0x48,
                0xCE, 0x3D, 0x02, 0x01, 0x06, 0x08, 0x2A, 0x86, 0x48,
                0xCE, 0x3D, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00
            ])
            publicKey = spkiPrefix.appending(raw).base64EncodedString()
        } else {
            publicKey = nil
        }

        return DeviceProof(signatureBase64: signature.base64EncodedString(),
                           publicKeyBase64: publicKey)
    }

    func deleteKey() {
        SecItemDelete(keyQuery as CFDictionary)
        markEnrolled(false)
    }

    private var keyQuery: [String: Any] {
        [
            kSecClass as String: kSecClassKey,
            kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
            kSecAttrKeyClass as String: kSecAttrKeyClassPrivate,
            kSecAttrApplicationTag as String: tag
        ]
    }

    private static func decodeBase64URL(_ value: String) -> Data? {
        var normalized = value.replacingOccurrences(of: "-", with: "+")
            .replacingOccurrences(of: "_", with: "/")
        let remainder = normalized.count % 4
        if remainder != 0 {
            normalized += String(repeating: "=", count: 4 - remainder)
        }
        return Data(base64Encoded: normalized)
    }
}
