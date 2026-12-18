import Foundation
import XCTest

final class WalletIdempotencyKeyStoreTests: XCTestCase {
    func testPersistsKeyAcrossStoreInstancesAndClearsAfterSuccess() {
        let suiteName = "WalletIdempotencyKeyStoreTests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName)!
        defer { defaults.removePersistentDomain(forName: suiteName) }

        WalletIdempotencyKeyStore.save("A1B2C3D4E5F6G7H8I9J0", username: "manager_one", defaults: defaults)
        XCTAssertEqual(
            WalletIdempotencyKeyStore.load(username: "manager_one", defaults: defaults),
            "A1B2C3D4E5F6G7H8I9J0"
        )

        WalletIdempotencyKeyStore.save(nil, username: "manager_one", defaults: defaults)
        XCTAssertNil(WalletIdempotencyKeyStore.load(username: "manager_one", defaults: defaults))
    }

    func testKeysAreIsolatedBetweenAccounts() {
        let suiteName = "WalletIdempotencyKeyStoreIsolationTests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName)!
        defer { defaults.removePersistentDomain(forName: suiteName) }

        WalletIdempotencyKeyStore.save("A1B2C3D4E5F6G7H8I9J0", username: "manager_one", defaults: defaults)
        WalletIdempotencyKeyStore.save("B1B2C3D4E5F6G7H8I9J0", username: "manager_two", defaults: defaults)

        XCTAssertEqual(WalletIdempotencyKeyStore.load(username: "manager_one", defaults: defaults), "A1B2C3D4E5F6G7H8I9J0")
        XCTAssertEqual(WalletIdempotencyKeyStore.load(username: "manager_two", defaults: defaults), "B1B2C3D4E5F6G7H8I9J0")
    }

    func testEmptyUsernameDoesNotReadOrWriteSharedKey() {
        let suiteName = "WalletIdempotencyKeyStoreEmptyAccountTests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName)!
        defer { defaults.removePersistentDomain(forName: suiteName) }

        WalletIdempotencyKeyStore.save("A1B2C3D4E5F6G7H8I9J0", username: "", defaults: defaults)
        XCTAssertNil(WalletIdempotencyKeyStore.load(username: "", defaults: defaults))
        XCTAssertNil(defaults.string(forKey: "ir.dorehami.wallet.pending-withdrawal."))
    }
}
