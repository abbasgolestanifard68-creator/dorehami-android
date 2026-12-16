import XCTest
@testable import Dorehami

final class AuthResponsePolicyTests: XCTestCase {
    func testAcceptsOnlyExplicitAuthenticatedResponseWithBothTokens() {
        XCTAssertTrue(
            AuthResponsePolicy.hasAuthenticatedSession(
                status: "authenticated",
                accessToken: "access",
                refreshToken: "refresh"
            )
        )
    }

    func testRejectsMissingOrUnexpectedStatus() {
        XCTAssertFalse(
            AuthResponsePolicy.hasAuthenticatedSession(
                status: nil,
                accessToken: "access",
                refreshToken: "refresh"
            )
        )
        XCTAssertFalse(
            AuthResponsePolicy.hasAuthenticatedSession(
                status: "registered",
                accessToken: "access",
                refreshToken: "refresh"
            )
        )
    }

    func testRejectsMissingOrEmptyTokens() {
        XCTAssertFalse(
            AuthResponsePolicy.hasAuthenticatedSession(
                status: "authenticated",
                accessToken: nil,
                refreshToken: "refresh"
            )
        )
        XCTAssertFalse(
            AuthResponsePolicy.hasAuthenticatedSession(
                status: "authenticated",
                accessToken: "access",
                refreshToken: ""
            )
        )
    }
}
