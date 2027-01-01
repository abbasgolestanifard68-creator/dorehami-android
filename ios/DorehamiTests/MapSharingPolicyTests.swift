import XCTest
@testable import Dorehami

final class MapSharingPolicyTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)

    func testAllowsRecentAccurateForegroundLocationAfterConsent() {
        XCTAssertTrue(MapSharingPolicy.canPublish(
            isForeground: true,
            sharingEnabled: true,
            accuracyMeters: 80,
            observedAt: now.addingTimeInterval(-10),
            now: now
        ))
    }

    func testRejectsBackgroundOrUnconsentedLocation() {
        XCTAssertFalse(MapSharingPolicy.canPublish(
            isForeground: false,
            sharingEnabled: true,
            accuracyMeters: 80,
            observedAt: now,
            now: now
        ))
        XCTAssertFalse(MapSharingPolicy.canPublish(
            isForeground: true,
            sharingEnabled: false,
            accuracyMeters: 80,
            observedAt: now,
            now: now
        ))
    }

    func testRejectsInaccurateStaleAndFutureLocation() {
        XCTAssertFalse(MapSharingPolicy.canPublish(
            isForeground: true,
            sharingEnabled: true,
            accuracyMeters: 1_001,
            observedAt: now,
            now: now
        ))
        XCTAssertFalse(MapSharingPolicy.canPublish(
            isForeground: true,
            sharingEnabled: true,
            accuracyMeters: 80,
            observedAt: now.addingTimeInterval(-61),
            now: now
        ))
        XCTAssertFalse(MapSharingPolicy.canPublish(
            isForeground: true,
            sharingEnabled: true,
            accuracyMeters: 80,
            observedAt: now.addingTimeInterval(31),
            now: now
        ))
    }
}
