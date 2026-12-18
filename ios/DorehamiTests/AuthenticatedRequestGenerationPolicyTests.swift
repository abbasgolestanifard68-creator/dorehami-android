import XCTest
@testable import Dorehami

final class AuthenticatedRequestGenerationPolicyTests: XCTestCase {
    func testRetryAllowedWithinSameLoginAcrossTokenRefresh() {
        let generation = UUID().uuidString
        XCTAssertTrue(
            AuthenticatedRequestGenerationPolicy.canRetry(
                expected: generation,
                current: generation
            )
        )
    }

    func testRetryRejectedAfterLogoutAndNewLogin() {
        XCTAssertFalse(
            AuthenticatedRequestGenerationPolicy.canRetry(
                expected: "old-session-generation",
                current: "new-session-generation"
            )
        )
    }

    func testEmptyGenerationFailsClosed() {
        XCTAssertFalse(
            AuthenticatedRequestGenerationPolicy.canRetry(
                expected: "",
                current: "new-session-generation"
            )
        )
        XCTAssertFalse(
            AuthenticatedRequestGenerationPolicy.canRetry(
                expected: "old-session-generation",
                current: ""
            )
        )
    }
}
