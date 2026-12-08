import XCTest
@testable import Dorehami

final class SessionTokenPairRollbackPolicyTests: XCTestCase {
    func testPreviousSessionIsKeptWhenBothOldTokensAreRestored() {
        XCTAssertTrue(
            SessionTokenPairRollbackPolicy.canKeepPreviousSession(
                previousAccessToken: "old-access",
                previousRefreshToken: "old-refresh",
                accessRestored: true,
                refreshRestored: true
            )
        )
    }

    func testPreviousSessionIsNotKeptWhenEitherRestorationFails() {
        XCTAssertFalse(
            SessionTokenPairRollbackPolicy.canKeepPreviousSession(
                previousAccessToken: "old-access",
                previousRefreshToken: "old-refresh",
                accessRestored: false,
                refreshRestored: true
            )
        )
        XCTAssertFalse(
            SessionTokenPairRollbackPolicy.canKeepPreviousSession(
                previousAccessToken: "old-access",
                previousRefreshToken: "old-refresh",
                accessRestored: true,
                refreshRestored: false
            )
        )
    }

    func testPartialOrEmptyPreviousPairIsNeverAuthenticated() {
        XCTAssertFalse(
            SessionTokenPairRollbackPolicy.canKeepPreviousSession(
                previousAccessToken: nil,
                previousRefreshToken: "old-refresh",
                accessRestored: true,
                refreshRestored: true
            )
        )
        XCTAssertFalse(
            SessionTokenPairRollbackPolicy.canKeepPreviousSession(
                previousAccessToken: "",
                previousRefreshToken: "old-refresh",
                accessRestored: true,
                refreshRestored: true
            )
        )
    }
}
