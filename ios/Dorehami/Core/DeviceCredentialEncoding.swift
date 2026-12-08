import Foundation

/// تبدیل‌های باینری مستقل از Keychain برای هم‌راستایی دقیق با Node.js crypto.
enum DeviceCredentialEncoding {
    static func decodeBase64URL(_ value: String) -> Data? {
        var normalized = value.replacingOccurrences(of: "-", with: "+")
            .replacingOccurrences(of: "_", with: "/")
        let remainder = normalized.count % 4
        if remainder != 0 {
            normalized += String(repeating: "=", count: 4 - remainder)
        }
        return Data(base64Encoded: normalized)
    }

    /// تبدیل نقطهٔ عمومی uncompressed P-256 (۶۵ بایت) به SPKI DER.
    static func subjectPublicKeyInfo(_ uncompressedPoint: Data) -> Data? {
        guard uncompressedPoint.count == 65, uncompressedPoint.first == 0x04 else {
            return nil
        }
        let prefix = Data([
            0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2A, 0x86, 0x48,
            0xCE, 0x3D, 0x02, 0x01, 0x06, 0x08, 0x2A, 0x86, 0x48,
            0xCE, 0x3D, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00
        ])
        var encoded = prefix
        encoded.append(uncompressedPoint)
        return encoded
    }
}
