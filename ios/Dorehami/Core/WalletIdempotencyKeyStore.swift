import Foundation

struct PendingWalletWithdrawal: Codable, Equatable {
    let idempotencyKey: String
    let amountIrr: Int64
    let destinationID: String
}

/// Persists the exact in-flight withdrawal request in the device-only Keychain.
/// Retries after app restart reuse the same idempotency key and request body.
enum WalletIdempotencyKeyStore {
    static func load(username: String) -> PendingWalletWithdrawal? {
        guard let account = normalizedAccount(username),
              let encoded = Keychain.get(storageKey(account: account)),
              let data = encoded.data(using: .utf8),
              let request = try? JSONDecoder().decode(PendingWalletWithdrawal.self, from: data),
              isValid(request) else { return nil }
        return request
    }

    @discardableResult
    static func save(_ value: PendingWalletWithdrawal?, username: String) -> Bool {
        guard let account = normalizedAccount(username) else { return false }
        let key = storageKey(account: account)
        guard let value else {
            return Keychain.delete(key) && Keychain.get(key) == nil
        }
        guard isValid(value),
              let data = try? JSONEncoder().encode(value),
              let encoded = String(data: data, encoding: .utf8),
              Keychain.set(encoded, for: key),
              load(username: account) == value else { return false }
        return true
    }

    private static func normalizedAccount(_ username: String) -> String? {
        let account = username.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return account.isEmpty ? nil : account
    }

    private static func isValid(_ request: PendingWalletWithdrawal) -> Bool {
        request.amountIrr > 0 &&
        request.idempotencyKey.range(of: "^[A-Za-z0-9_-]{20,128}$", options: .regularExpression) != nil &&
        !request.destinationID.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private static func storageKey(account: String) -> String {
        "wallet.pending-withdrawal.\(account)"
    }
}
