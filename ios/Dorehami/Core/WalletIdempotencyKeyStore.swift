import Foundation

/// Stores the idempotency key for an in-flight wallet withdrawal.
/// The key is scoped to the signed-in username and is not a financial secret.
enum WalletIdempotencyKeyStore {
    static func load(username: String, defaults: UserDefaults = .standard) -> String? {
        guard !username.isEmpty else { return nil }
        return defaults.string(forKey: storageKey(username: username))
    }

    static func save(_ value: String?, username: String, defaults: UserDefaults = .standard) {
        guard !username.isEmpty else { return }
        let key = storageKey(username: username)
        if let value, !value.isEmpty {
            defaults.set(value, forKey: key)
        } else {
            defaults.removeObject(forKey: key)
        }
    }

    private static func storageKey(username: String) -> String {
        "ir.dorehami.wallet.pending-withdrawal.\(username.lowercased())"
    }
}
