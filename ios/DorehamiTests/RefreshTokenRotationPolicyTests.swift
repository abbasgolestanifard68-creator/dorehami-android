import XCTest
@testable import Dorehami

final class RefreshTokenRotationPolicyTests: XCTestCase {
    func testCurrentRequestTokenCanApplyRotation() {
        XCTAssertTrue(
            RefreshTokenRotationPolicy.canApply(
                expectedRefreshToken: "refresh-before-request",
                currentRefreshToken: "refresh-before-request"
            )
        )
    }

    func testLogoutOrNewerRotationRejectsLateResponseWithoutClearingCurrentSession() {
        XCTAssertFalse(
            RefreshTokenRotationPolicy.canApply(
                expectedRefreshToken: "refresh-before-logout",
                currentRefreshToken: nil
            )
        )
        XCTAssertFalse(
            RefreshTokenRotationPolicy.canApply(
                expectedRefreshToken: "old-refresh",
                currentRefreshToken: "newer-refresh"
            )
        )
    }

    func testEmptyExpectedTokenIsNeverAccepted() {
        XCTAssertFalse(
            RefreshTokenRotationPolicy.canApply(
                expectedRefreshToken: "",
                currentRefreshToken: ""
            )
        )
    }
}
