import Foundation
import Combine
import Security

/// ذخیرهٔ توکن‌ها در Keychain فقط تا زمان بازبودن قفل دستگاه.
enum Keychain {
    private static let service = "ir.dorehami.app.session"

    private static func baseQuery(_ key: String) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key,
        ]
    }

    /// مقدار را بدون حذف پیشاپیش رکورد موجود به‌روزرسانی می‌کند.
    /// در صورت نبود رکورد، آن را ایجاد می‌کند؛ رقابت هم‌زمان add نیز مدیریت می‌شود.
    @discardableResult
    static func set(_ value: String, for key: String) -> Bool {
        guard !value.isEmpty else { return false }
        let query = baseQuery(key)
        let attributes: [String: Any] = [
            kSecValueData as String: Data(value.utf8),
            // Apply the same device-only accessibility policy to legacy items on update.
            kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        ]

        var status = SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
        if status == errSecItemNotFound {
            var add = query
            add[kSecValueData as String] = Data(value.utf8)
            add[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
            status = SecItemAdd(add as CFDictionary, nil)

            // اگر یک عملیات هم‌زمان رکورد را ساخته باشد، همان را به‌روزرسانی کن.
            if status == errSecDuplicateItem {
                status = SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
            }
        }
        guard status == errSecSuccess else { return false }
        return get(key) == value
    }

    static func get(_ key: String) -> String? {
        var query = baseQuery(key)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var output: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &output) == errSecSuccess,
              let data = output as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func delete(_ key: String) {
        SecItemDelete(baseQuery(key) as CFDictionary)
    }
}

/// توکن‌ها فقط در Keychain می‌مانند؛ نام نمایشی در UserDefaults ذخیره می‌شود.
final class SessionStore: ObservableObject {
    @Published private(set) var isLoggedIn = false
    @Published private(set) var displayName = ""
    private(set) var username = ""

    init() {
        let defaults = UserDefaults.standard
        if !defaults.bool(forKey: "hasLaunched") {
            Keychain.delete("access")
            Keychain.delete("refresh")
            defaults.set(true, forKey: "hasLaunched")
        }
        let storedAccessToken = Keychain.get("access")
        let storedRefreshToken = Keychain.get("refresh")
        // رکوردهای خالی/قدیمی نباید برنامه را وارد وضعیت احراز هویت‌شده کنند.
        isLoggedIn = storedAccessToken?.isEmpty == false && storedRefreshToken?.isEmpty == false
        displayName = defaults.string(forKey: "displayName") ?? ""
        username = defaults.string(forKey: "username") ?? ""
    }

    var accessToken: String? { Keychain.get("access") }
    var refreshToken: String? { Keychain.get("refresh") }

    @discardableResult
    func save(access: String, refresh: String, name: String, username: String = "") -> Bool {
        guard !access.isEmpty, !refresh.isEmpty,
              Keychain.set(access, for: "access"),
              Keychain.set(refresh, for: "refresh"),
              Keychain.get("access") == access,
              Keychain.get("refresh") == refresh else {
            clear()
            return false
        }
        UserDefaults.standard.set(name, forKey: "displayName")
        UserDefaults.standard.set(username, forKey: "username")
        displayName = name
        self.username = username
        isLoggedIn = true
        return true
    }

    /// ذخیرهٔ جفت توکن چرخشی؛ وضعیت ورود فقط پس از read-back هر دو توکن فعال می‌شود.
    @discardableResult
    func updateTokens(access: String, refresh: String, expectedRefreshToken: String) -> Bool {
        // A late refresh response must not restore a session after logout or a newer rotation.
        guard RefreshTokenRotationPolicy.canApply(
            expectedRefreshToken: expectedRefreshToken,
            currentRefreshToken: refreshToken
        ) else {
            // A stale response must never clear a newer session.
            return false
        }
        guard !access.isEmpty, !refresh.isEmpty,
              Keychain.set(access, for: "access"),
              Keychain.set(refresh, for: "refresh"),
              Keychain.get("access") == access,
              Keychain.get("refresh") == refresh else {
            clear()
            return false
        }
        isLoggedIn = true
        return true
    }

    func clear() {
        Keychain.delete("access")
        Keychain.delete("refresh")
        UserDefaults.standard.removeObject(forKey: "displayName")
        UserDefaults.standard.removeObject(forKey: "username")
        displayName = ""
        username = ""
        isLoggedIn = false
    }
}
