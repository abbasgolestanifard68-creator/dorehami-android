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

    func testStaleRefreshFailureCannotClearNewerSession() {
        XCTAssertFalse(
            RefreshTokenRotationPolicy.canApply(
                expectedRefreshToken: "old-refresh-token",
                currentRefreshToken: "new-login-token"
            )
        )
        XCTAssertTrue(
            RefreshTokenRotationPolicy.canApply(
                expectedRefreshToken: "old-refresh-token",
                currentRefreshToken: "old-refresh-token"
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

    func testPendingRefreshRequestReusesSameKeyForSameRefreshToken() {
        let existing = PendingRefreshReplayRequest(
            refreshToken: "old-refresh-token",
            idempotencyKey: String(repeating: "a", count: 43)
        )
        let resolved = RefreshReplayRequestPolicy.resolve(
            existing: existing,
            currentRefreshToken: "old-refresh-token",
            newIdempotencyKey: String(repeating: "b", count: 43)
        )
        XCTAssertEqual(resolved, existing)
    }

    func testPendingRefreshRequestCreatesNewKeyAfterTokenRotation() {
        let existing = PendingRefreshReplayRequest(
            refreshToken: "old-refresh-token",
            idempotencyKey: String(repeating: "a", count: 43)
        )
        let resolved = RefreshReplayRequestPolicy.resolve(
            existing: existing,
            currentRefreshToken: "new-refresh-token",
            newIdempotencyKey: String(repeating: "b", count: 43)
        )
        XCTAssertEqual(resolved?.refreshToken, "new-refresh-token")
        XCTAssertEqual(resolved?.idempotencyKey, String(repeating: "b", count: 43))
    }

    func testMalformedOrMissingNewIdempotencyKeyFailsClosed() {
        XCTAssertNil(
            RefreshReplayRequestPolicy.resolve(
                existing: nil,
                currentRefreshToken: "refresh",
                newIdempotencyKey: "too-short"
            )
        )
        let malformedExisting = PendingRefreshReplayRequest(
            refreshToken: "refresh",
            idempotencyKey: "too-short"
        )
        XCTAssertNil(
            RefreshReplayRequestPolicy.resolve(
                existing: malformedExisting,
                currentRefreshToken: "refresh",
                newIdempotencyKey: String(repeating: "b", count: 43)
            )
        )
    }

    func testPendingRequestIsClearedOnlyForItsOriginalRefreshToken() {
        let pending = PendingRefreshReplayRequest(
            refreshToken: "old-refresh-token",
            idempotencyKey: String(repeating: "a", count: 43)
        )
        XCTAssertTrue(RefreshReplayRequestPolicy.shouldClear(pending: pending, expectedRefreshToken: "old-refresh-token"))
        XCTAssertFalse(RefreshReplayRequestPolicy.shouldClear(pending: pending, expectedRefreshToken: "new-refresh-token"))
    }
}
