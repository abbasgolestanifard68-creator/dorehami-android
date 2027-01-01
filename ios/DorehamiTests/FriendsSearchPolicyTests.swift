import XCTest
@testable import Dorehami

final class FriendsSearchPolicyTests: XCTestCase {
    func testNormalizesPublicAccountAddress() {
        XCTAssertEqual(FriendsSearchPolicy.normalize("@ali_123"), "ali_123")
        XCTAssertEqual(FriendsSearchPolicy.normalize("  ali_123  "), "ali_123")
    }

    func testRejectsInvalidOrUnsafeAccountIdentifiers() {
        XCTAssertNil(FriendsSearchPolicy.normalize("ab"))
        XCTAssertNil(FriendsSearchPolicy.normalize("user.name"))
        XCTAssertNil(FriendsSearchPolicy.normalize("نام_کاربری"))
        XCTAssertNil(FriendsSearchPolicy.normalize("ali_123&admin=true"))
        XCTAssertNil(FriendsSearchPolicy.normalize("@"))
    }
}
