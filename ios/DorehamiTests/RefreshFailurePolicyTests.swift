import XCTest
@testable import Dorehami

final class RefreshFailurePolicyTests: XCTestCase {
    func testTransientTransportAndServerFailuresPreserveSession() {
        for status in [0, 408, 429, 500, 502, 503, 504, 599] {
            XCTAssertTrue(
                RefreshFailurePolicy.shouldPreserveSession(forHTTPStatus: status),
                "HTTP status \\(status) should preserve local credentials."
            )
        }
    }

    func testDefinitiveClientAndAuthenticationFailuresDoNotPreserveSession() {
        for status in [400, 401, 403, 404, 409, 422] {
            XCTAssertFalse(
                RefreshFailurePolicy.shouldPreserveSession(forHTTPStatus: status),
                "HTTP status \\(status) should not preserve a rejected session."
            )
        }
    }
}
