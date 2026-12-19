import Foundation
import XCTest
@testable import Dorehami

final class WalletIdempotencyKeyStoreTests: XCTestCase {
    private func pending(_ key: String, amount: Int64 = 1250000, destination: String = "00000000-0000-4000-8000-000000000001") -> PendingWalletWithdrawal {
        PendingWalletWithdrawal(idempotencyKey: key, amountIrr: amount, destinationID: destination)
    }

    func testPersistsExactRequestAcrossStoreInstancesAndClearsAfterSuccess() {
        let suiteName = "WalletIdempotencyKeyStoreTests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName)!
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let request = pending("A1B2C3D4E5F6G7H8I9J0")
        WalletIdempotencyKeyStore.save(request, username: "manager_one", defaults: defaults)
        XCTAssertEqual(WalletIdempotencyKeyStore.load(username: "manager_one", defaults: defaults), request)

        WalletIdempotencyKeyStore.save(nil, username: "manager_one", defaults: defaults)
        XCTAssertNil(WalletIdempotencyKeyStore.load(username: "manager_one", defaults: defaults))
    }

    func testPendingRequestsAreIsolatedBetweenAccounts() {
        let suiteName = "WalletIdempotencyKeyStoreIsolationTests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName)!
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let first = pending("A1B2C3D4E5F6G7H8I9J0")
        let second = pending("B1B2C3D4E5F6G7H8I9J0", amount: 2400000)
        WalletIdempotencyKeyStore.save(first, username: "manager_one", defaults: defaults)
        WalletIdempotencyKeyStore.save(second, username: "manager_two", defaults: defaults)

        XCTAssertEqual(WalletIdempotencyKeyStore.load(username: "manager_one", defaults: defaults), first)
        XCTAssertEqual(WalletIdempotencyKeyStore.load(username: "manager_two", defaults: defaults), second)
    }

    func testEmptyUsernameDoesNotReadOrWriteSharedKey() {
        let suiteName = "WalletIdempotencyKeyStoreEmptyAccountTests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName)!
        defer { defaults.removePersistentDomain(forName: suiteName) }

        WalletIdempotencyKeyStore.save(pending("A1B2C3D4E5F6G7H8I9J0"), username: "", defaults: defaults)
        XCTAssertNil(WalletIdempotencyKeyStore.load(username: "", defaults: defaults))
        XCTAssertNil(defaults.data(forKey: "ir.dorehami.wallet.pending-withdrawal."))
    }

    func testInvalidStoredPayloadIsIgnored() throws {
        let suiteName = "WalletIdempotencyKeyStoreInvalidPayloadTests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName)!
        defer { defaults.removePersistentDomain(forName: suiteName) }
        let key = "ir.dorehami.wallet.pending-withdrawal.manager_one"
        defaults.set(try JSONSerialization.data(withJSONObject: [
            "idempotencyKey": "bad",
            "amountIrr": 0,
            "destinationID": ""
        ]), forKey: key)
        XCTAssertNil(WalletIdempotencyKeyStore.load(username: "manager_one", defaults: defaults))
    }
}
