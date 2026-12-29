import Foundation
import LocalAuthentication
import Security

/// کلید امضای P-256 مختص هر حساب؛ کلید خصوصی فقط در Secure Enclave می‌ماند.
struct DeviceProof {
    let signatureBase64: String
    let publicKeyBase64: String?
}

enum DeviceCredentialEnrollmentPolicy {
    /// Never replace a local key automatically: the server may already know its public key,
    /// even if the local enrollment marker was lost or the previous response timed out.
    static func shouldReuseExistingKey(hasExistingKey: Bool) -> Bool {
        hasExistingKey
    }

    /// A 2xx response alone is insufficient; only the documented server status confirms enrollment.
    static func shouldMarkEnrolled(serverStatus: String?) -> Bool {
        serverStatus == "registered"
    }
}

enum DeviceCredentialError: Error {
    case biometricUnavailable
    case keyCreationFailed
    case keyLookupFailed
    case keyMissing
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
        lookup[kSecMatchLimit as String] = kSecMatchLimitOne
        var existingItem: CFTypeRef?
        let lookupStatus = SecItemCopyMatching(lookup as CFDictionary, &existingItem)
        if lookupStatus == errSecSuccess {
            guard existingItem is SecKey,
                  DeviceCredentialEnrollmentPolicy.shouldReuseExistingKey(hasExistingKey: true) else {
                throw DeviceCredentialError.keyLookupFailed
            }
            return
        }
        guard lookupStatus == errSecItemNotFound else {
            // Do not mistake locked/inaccessible Keychain records for missing keys.
            throw DeviceCredentialError.keyLookupFailed
        }
        // A marker without its private key means the biometric set/key was invalidated.
        // Never silently create a replacement for a server-registered credential.
        if isMarkedEnrolled {
            throw DeviceCredentialError.keyMissing
        }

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
        guard let challenge = DeviceCredentialEncoding.decodeBase64URL(challengeBase64URL), !challenge.isEmpty else {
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
        let keyStatus = SecItemCopyMatching(query as CFDictionary, &item)
        guard keyStatus == errSecSuccess, let privateKey = item as? SecKey else {
            throw keyStatus == errSecItemNotFound
                ? DeviceCredentialError.keyMissing
                : DeviceCredentialError.keyLookupFailed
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
            guard let spki = DeviceCredentialEncoding.subjectPublicKeyInfo(raw) else {
                throw DeviceCredentialError.publicKeyExportFailed
            }
            publicKey = spki.base64EncodedString()
        } else {
            publicKey = nil
        }

        return DeviceProof(signatureBase64: signature.base64EncodedString(),
                           publicKeyBase64: publicKey)
    }

    /// The server revocation is authoritative. Always hide the biometric-login option
    /// after confirmed remote revocation, but report whether local Keychain cleanup succeeded.
    @discardableResult
    func deleteKey() -> Bool {
        let status = SecItemDelete(keyQuery as CFDictionary)
        markEnrolled(false)
        return status == errSecSuccess || status == errSecItemNotFound
    }

    private var keyQuery: [String: Any] {
        [
            kSecClass as String: kSecClassKey,
            kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
            kSecAttrKeyClass as String: kSecAttrKeyClassPrivate,
            kSecAttrApplicationTag as String: tag
        ]
    }

}
