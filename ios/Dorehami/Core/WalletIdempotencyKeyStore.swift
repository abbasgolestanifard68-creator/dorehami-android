import Foundation

struct PendingWalletWithdrawal: Equatable {
    let idempotencyKey: String
    let amountIrr: Int64
    let destinationID: String
}

/// Persists the complete in-flight request per account so retries after app restart
/// reuse both the same idempotency key and the exact original request body.
enum WalletIdempotencyKeyStore {
    static func load(username: String, defaults: UserDefaults = .standard) -> PendingWalletWithdrawal? {
        guard !username.isEmpty,
              let data = defaults.data(forKey: storageKey(username: username)),
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let key = object["idempotencyKey"] as? String,
              key.range(of: "^[A-Za-z0-9_-]{20,128}$", options: .regularExpression) != nil,
              let amount = object["amountIrr"] as? NSNumber,
              amount.int64Value > 0,
              let destination = object["destinationID"] as? String,
              !destination.isEmpty else { return nil }
        return PendingWalletWithdrawal(
            idempotencyKey: key,
            amountIrr: amount.int64Value,
            destinationID: destination
        )
    }

    static func save(_ value: PendingWalletWithdrawal?, username: String, defaults: UserDefaults = .standard) {
        guard !username.isEmpty else { return }
        let storageKey = storageKey(username: username)
        guard let value else {
            defaults.removeObject(forKey: storageKey)
            return
        }
        guard value.amountIrr > 0,
              value.idempotencyKey.range(of: "^[A-Za-z0-9_-]{20,128}$", options: .regularExpression) != nil,
              !value.destinationID.isEmpty,
              let data = try? JSONSerialization.data(withJSONObject: [
                "idempotencyKey": value.idempotencyKey,
                "amountIrr": NSNumber(value: value.amountIrr),
                "destinationID": value.destinationID
              ]) else { return }
        defaults.set(data, forKey: storageKey)
    }

    private static func storageKey(username: String) -> String {
        "ir.dorehami.wallet.pending-withdrawal.\(username.lowercased())"
    }
}
