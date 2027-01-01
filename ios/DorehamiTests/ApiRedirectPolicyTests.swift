import XCTest
@testable import Dorehami

final class ApiRedirectPolicyTests: XCTestCase {
    func testAllHTTPRedirectsAreRejectedBeforeAuthorizationCanBeForwarded() {
        for status in [301, 302, 303, 307, 308] {
            XCTAssertFalse(ApiRedirectPolicy.shouldFollowRedirect(statusCode: status))
        }
    }
}
