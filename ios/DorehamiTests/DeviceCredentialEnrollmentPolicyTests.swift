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

    func testMarksEnrollmentOnlyForExplicitRegisteredStatus() {
        XCTAssertTrue(
            DeviceCredentialEnrollmentPolicy.shouldMarkEnrolled(serverStatus: "registered")
        )
        XCTAssertFalse(
            DeviceCredentialEnrollmentPolicy.shouldMarkEnrolled(serverStatus: "ok")
        )
        XCTAssertFalse(
            DeviceCredentialEnrollmentPolicy.shouldMarkEnrolled(serverStatus: nil)
        )
    }
}
