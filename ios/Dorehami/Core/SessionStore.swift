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
            kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        ]

        var status = SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
        if status == errSecItemNotFound {
            var add = query
            add[kSecValueData as String] = Data(value.utf8)
            add[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
            status = SecItemAdd(add as CFDictionary, nil)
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

    @discardableResult
    static func delete(_ key: String) -> Bool {
        let status = SecItemDelete(baseQuery(key) as CFDictionary)
        return status == errSecSuccess || status == errSecItemNotFound
    }

    /// Best-effort restoration used when a two-item token rotation partially fails.
    @discardableResult
    static func restore(_ value: String?, for key: String) -> Bool {
        guard let value else { return delete(key) && get(key) == nil }
        return set(value, for: key)
    }
}


/// One pending refresh operation is persisted as a single Keychain item so a process
/// termination cannot separate the original refresh token from its idempotency key.
struct PendingRefreshReplayRequest: Codable, Equatable {
    let refreshToken: String
    let idempotencyKey: String
}

enum RefreshReplayRequestPolicy {
    static func isValidIdempotencyKey(_ value: String) -> Bool {
        value.range(of: "^[A-Za-z0-9_-]{43,128}$", options: .regularExpression) != nil
    }

    static func resolve(
        existing: PendingRefreshReplayRequest?,
        currentRefreshToken: String,
        newIdempotencyKey: String?
    ) -> PendingRefreshReplayRequest? {
        if let existing, existing.refreshToken == currentRefreshToken {
            guard isValidIdempotencyKey(existing.idempotencyKey) else { return nil }
            return existing
        }
        guard let newIdempotencyKey, isValidIdempotencyKey(newIdempotencyKey) else { return nil }
        return PendingRefreshReplayRequest(
            refreshToken: currentRefreshToken,
            idempotencyKey: newIdempotencyKey
        )
    }

    static func shouldClear(
        pending: PendingRefreshReplayRequest?,
        expectedRefreshToken: String
    ) -> Bool {
        pending?.refreshToken == expectedRefreshToken
    }
}

/// Decide whether a failed token-pair write can safely retain the previous session.
enum SessionTokenPairRollbackPolicy {
    static func canKeepPreviousSession(
        previousAccessToken: String?,
        previousRefreshToken: String?,
        accessRestored: Bool,
        refreshRestored: Bool
    ) -> Bool {
        accessRestored && refreshRestored &&
        previousAccessToken?.isEmpty == false &&
        previousRefreshToken?.isEmpty == false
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
            Keychain.delete("refreshPending")
            defaults.set(true, forKey: "hasLaunched")
        }
        let storedAccessToken = Keychain.get("access")
        let storedRefreshToken = Keychain.get("refresh")
        isLoggedIn = storedAccessToken?.isEmpty == false && storedRefreshToken?.isEmpty == false
        displayName = defaults.string(forKey: "displayName") ?? ""
        username = defaults.string(forKey: "username") ?? ""
    }

    var accessToken: String? { Keychain.get("access") }
    var refreshToken: String? { Keychain.get("refresh") }

    @discardableResult
    func save(access: String, refresh: String, name: String, username: String = "") -> Bool {
        guard !access.isEmpty, !refresh.isEmpty else { return false }

        let previousAccess = Keychain.get("access")
        let previousRefresh = Keychain.get("refresh")

        func rollbackPreviousPair() {
            // A failed login/token write must not destroy a previously valid session.
            let refreshRestored = Keychain.restore(previousRefresh, for: "refresh")
            let accessRestored = Keychain.restore(previousAccess, for: "access")
            let canKeep = SessionTokenPairRollbackPolicy.canKeepPreviousSession(
                previousAccessToken: previousAccess,
                previousRefreshToken: previousRefresh,
                accessRestored: accessRestored,
                refreshRestored: refreshRestored
            )
            if canKeep {
                isLoggedIn = true
            } else {
                clear()
            }
        }

        guard Keychain.set(access, for: "access") else {
            rollbackPreviousPair()
            return false
        }
        guard Keychain.set(refresh, for: "refresh"),
              Keychain.get("access") == access,
              Keychain.get("refresh") == refresh else {
            rollbackPreviousPair()
            return false
        }

        Keychain.delete("refreshPending")
        UserDefaults.standard.set(name, forKey: "displayName")
        UserDefaults.standard.set(username, forKey: "username")
        displayName = name
        self.username = username
        isLoggedIn = true
        return true
    }

    /// Persist the exact refresh request identity before network I/O.
    /// A retry for the same old token must reuse this key after app/process termination.
    func prepareRefreshReplayIdempotencyKey(for refreshToken: String) -> String? {
        guard !refreshToken.isEmpty else { return nil }
        let existing: PendingRefreshReplayRequest?
        if let raw = Keychain.get("refreshPending") {
            guard let data = raw.data(using: .utf8),
                  let decoded = try? JSONDecoder().decode(PendingRefreshReplayRequest.self, from: data) else {
                // Never replace an unreadable pending key: doing so could turn a safe retry into reuse detection.
                return nil
            }
            existing = decoded
        } else {
            existing = nil
        }

        let newKey = Self.makeRefreshIdempotencyKey()
        guard let pending = RefreshReplayRequestPolicy.resolve(
            existing: existing,
            currentRefreshToken: refreshToken,
            newIdempotencyKey: newKey
        ) else { return nil }

        if let existing, pending == existing { return pending.idempotencyKey }
        guard let data = try? JSONEncoder().encode(pending),
              let encoded = String(data: data, encoding: .utf8),
              Keychain.set(encoded, for: "refreshPending"),
              let readBack = Keychain.get("refreshPending")?.data(using: .utf8),
              let verified = try? JSONDecoder().decode(PendingRefreshReplayRequest.self, from: readBack),
              verified == pending else {
            return nil
        }
        return pending.idempotencyKey
    }

    /// Clear only the pending operation that produced the successfully persisted token pair.
    func clearPendingRefreshReplay(for expectedRefreshToken: String) {
        guard let raw = Keychain.get("refreshPending"),
              let data = raw.data(using: .utf8),
              let pending = try? JSONDecoder().decode(PendingRefreshReplayRequest.self, from: data),
              RefreshReplayRequestPolicy.shouldClear(pending: pending, expectedRefreshToken: expectedRefreshToken) else {
            return
        }
        Keychain.delete("refreshPending")
    }

    private static func makeRefreshIdempotencyKey() -> String? {
        var bytes = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else {
            return nil
        }
        return Data(bytes)
            .base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    /// ذخیرهٔ جفت توکن چرخشی؛ در شکست جزئی، جفت قبلی تا حد امکان بازیابی می‌شود.
    @discardableResult
    func updateTokens(access: String, refresh: String, expectedRefreshToken: String) -> Bool {
        guard RefreshTokenRotationPolicy.canApply(
            expectedRefreshToken: expectedRefreshToken,
            currentRefreshToken: refreshToken
        ) else {
            // A stale response must never clear a newer session.
            return false
        }
        guard !access.isEmpty, !refresh.isEmpty else { return false }

        let previousAccess = Keychain.get("access")
        let previousRefresh = Keychain.get("refresh")

        func rollbackPreviousPair() {
            // Restore the refresh credential first; neither value is considered valid
            // unless both restorations are confirmed by the Keychain API.
            let refreshRestored = Keychain.restore(previousRefresh, for: "refresh")
            let accessRestored = Keychain.restore(previousAccess, for: "access")
            let canKeep = SessionTokenPairRollbackPolicy.canKeepPreviousSession(
                previousAccessToken: previousAccess,
                previousRefreshToken: previousRefresh,
                accessRestored: accessRestored,
                refreshRestored: refreshRestored
            )
            if !canKeep { clear() }
        }

        guard Keychain.set(access, for: "access") else {
            rollbackPreviousPair()
            return false
        }
        guard Keychain.set(refresh, for: "refresh"),
              Keychain.get("access") == access,
              Keychain.get("refresh") == refresh else {
            rollbackPreviousPair()
            return false
        }
        isLoggedIn = true
        return true
    }

    /// Clear only the session that produced a definitive refresh failure; a newer login wins.
    @discardableResult
    func clear(ifRefreshTokenMatches expectedRefreshToken: String) -> Bool {
        guard RefreshTokenRotationPolicy.canApply(
            expectedRefreshToken: expectedRefreshToken,
            currentRefreshToken: refreshToken
        ) else { return false }
        clear()
        return true
    }

    func clear() {
        Keychain.delete("access")
        Keychain.delete("refresh")
        Keychain.delete("refreshPending")
        UserDefaults.standard.removeObject(forKey: "displayName")
        UserDefaults.standard.removeObject(forKey: "username")
        displayName = ""
        username = ""
        isLoggedIn = false
    }
}
