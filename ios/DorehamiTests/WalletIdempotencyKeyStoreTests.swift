import XCTest
@testable import Dorehami

final class WalletIdempotencyKeyStoreTests: XCTestCase {
    private func pending(_ key: String, amount: Int64 = 1250000, destination: String = "00000000-0000-4000-8000-000000000001") -> PendingWalletWithdrawal {
        PendingWalletWithdrawal(idempotencyKey: key, amountIrr: amount, destinationID: destination)
    }

    func testPersistsExactRequestAcrossStoreInstancesAndClearsAfterSuccess() {
        let username = "wallet_store_\(UUID().uuidString)"
        defer { WalletIdempotencyKeyStore.save(nil, username: username) }

        let request = pending("A1B2C3D4E5F6G7H8I9J0")
        XCTAssertTrue(WalletIdempotencyKeyStore.save(request, username: username))
        XCTAssertEqual(WalletIdempotencyKeyStore.load(username: username), request)

        XCTAssertTrue(WalletIdempotencyKeyStore.save(nil, username: username))
        XCTAssertNil(WalletIdempotencyKeyStore.load(username: username))
    }

    func testPendingRequestsAreIsolatedBetweenAccounts() {
        let firstUser = "wallet_first_\(UUID().uuidString)"
        let secondUser = "wallet_second_\(UUID().uuidString)"
        defer {
            WalletIdempotencyKeyStore.save(nil, username: firstUser)
            WalletIdempotencyKeyStore.save(nil, username: secondUser)
        }

        let first = pending("A1B2C3D4E5F6G7H8I9J0")
        let second = pending("B1C2D3E4F5G6H7I9J0K1", amount: 2400000)
        XCTAssertTrue(WalletIdempotencyKeyStore.save(first, username: firstUser))
        XCTAssertTrue(WalletIdempotencyKeyStore.save(second, username: secondUser))

        XCTAssertEqual(WalletIdempotencyKeyStore.load(username: firstUser), first)
        XCTAssertEqual(WalletIdempotencyKeyStore.load(username: secondUser), second)
    }

    func testEmptyUsernameDoesNotReadOrWriteSharedKey() {
        XCTAssertFalse(WalletIdempotencyKeyStore.save(pending("A1B2C3D4E5F6G7H8I9J0"), username: ""))
        XCTAssertNil(WalletIdempotencyKeyStore.load(username: ""))
    }

    func testInvalidStoredPayloadIsIgnored() throws {
        let username = "wallet_invalid_\(UUID().uuidString)"
        defer { WalletIdempotencyKeyStore.save(nil, username: username) }
        let key = "wallet.pending-withdrawal.\(username.lowercased())"
        let invalid = try JSONEncoder().encode(PendingWalletWithdrawal(
            idempotencyKey: "bad",
            amountIrr: 0,
            destinationID: ""
        ))
        XCTAssertTrue(Keychain.set(String(data: invalid, encoding: .utf8)!, for: key))
        XCTAssertNil(WalletIdempotencyKeyStore.load(username: username))
    }
}
