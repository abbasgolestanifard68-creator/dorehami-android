import XCTest
@testable import Dorehami

final class KeychainTests: XCTestCase {
    func testStoresReadsUpdatesAndDeletesDeviceCredential() {
        let key = "test-\(UUID().uuidString)"
        defer { Keychain.delete(key) }

        XCTAssertTrue(Keychain.set("first-token", for: key))
        XCTAssertEqual(Keychain.get(key), "first-token")

        XCTAssertTrue(Keychain.set("rotated-token", for: key))
        XCTAssertEqual(Keychain.get(key), "rotated-token")

        Keychain.delete(key)
        XCTAssertNil(Keychain.get(key))
    }

    func testRejectsEmptyCredentialWithoutOverwritingExistingValue() {
        let key = "test-\(UUID().uuidString)"
        defer { Keychain.delete(key) }

        XCTAssertTrue(Keychain.set("valid-token", for: key))
        XCTAssertFalse(Keychain.set("", for: key))
        XCTAssertEqual(Keychain.get(key), "valid-token")
    }
}
