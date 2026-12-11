import Foundation
import Security

/// نشست کاربر (توکن‌ها + نام). فقط در Keychain ذخیره می‌شود.
struct Session: Codable, Equatable {
    var accessToken: String
    var refreshToken: String
    var username: String
    var firstName: String
    var lastName: String

    var displayName: String {
        let full = (firstName + " " + lastName).trimmingCharacters(in: .whitespaces)
        return full.isEmpty ? username : full
    }
}

/// ذخیرهٔ امن در Keychain (معادل Keystore در اندروید).
enum Keychain {
    private static let service = "ir.dorehami.app.session"

    private static func baseQuery(_ key: String) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key,
        ]
    }

    static func set(_ data: Data, for key: String) {
        SecItemDelete(baseQuery(key) as CFDictionary)
        var add = baseQuery(key)
        add[kSecValueData as String] = data
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(add as CFDictionary, nil)
    }

    static func get(_ key: String) -> Data? {
        var q = baseQuery(key)
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess else { return nil }
        return out as? Data
    }

    static func delete(_ key: String) {
        SecItemDelete(baseQuery(key) as CFDictionary)
    }
}

final class SessionStore: ObservableObject {
    @Published private(set) var session: Session?
    private static let key = "session"

    init() {
        let defaults = UserDefaults.standard
        // Keychain بعد از حذف اپ هم می‌ماند؛ با اولین اجرای بعد از نصب تمیزش می‌کنیم
        if !defaults.bool(forKey: "hasLaunched") {
            Keychain.delete(Self.key)
            defaults.set(true, forKey: "hasLaunched")
        }
        if let data = Keychain.get(Self.key), let s = try? JSONDecoder().decode(Session.self, from: data) {
            session = s
        }
    }

    func save(_ s: Session) {
        if let data = try? JSONEncoder().encode(s) {
            Keychain.set(data, for: Self.key)
        }
        session = s
    }

    func clear() {
        Keychain.delete(Self.key)
        session = nil
    }
}

/// شناسهٔ تصادفی نصب اپ (نه شناسهٔ سخت‌افزار گوشی)؛ الگوی مورد قبول بک‌اند: [a-zA-Z0-9_-]{8,64}.
enum InstallationId {
    static var value: String {
        let defaults = UserDefaults.standard
        if let existing = defaults.string(forKey: "installationId"), Validators.isValidInstallationId(existing) {
            return existing
        }
        let id = UUID().uuidString
        defaults.set(id, forKey: "installationId")
        return id
    }
}
