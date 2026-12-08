import XCTest
@testable import Dorehami

final class DeviceCredentialEnrollmentPolicyTests: XCTestCase {
    func testAlwaysReusesAnExistingKeyEvenIfEnrollmentMarkerWasLost() {
        XCTAssertTrue(
            DeviceCredentialEnrollmentPolicy.shouldReuseExistingKey(
                hasExistingKey: true
            )
        )
    }

    func testCreatesAKeyOnlyWhenNoExistingKeyWasFound() {
        XCTAssertFalse(
            DeviceCredentialEnrollmentPolicy.shouldReuseExistingKey(
                hasExistingKey: false
            )
        )
    }
}
