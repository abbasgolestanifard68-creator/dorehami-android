import XCTest
@testable import Dorehami

final class DeviceCredentialEnrollmentPolicyTests: XCTestCase {
    func testReusesExistingKeyWhenServerEnrollmentMarkerIsPresent() {
        XCTAssertTrue(
            DeviceCredentialEnrollmentPolicy.shouldReuseExistingKey(
                isMarkedEnrolled: true,
                hasExistingKey: true
            )
        )
    }

    func testDoesNotTreatMissingKeyAsReusableForRegisteredCredential() {
        XCTAssertFalse(
            DeviceCredentialEnrollmentPolicy.shouldReuseExistingKey(
                isMarkedEnrolled: true,
                hasExistingKey: false
            )
        )
    }

    func testAllowsReplacingOrphanedKeyBeforeServerEnrollment() {
        XCTAssertFalse(
            DeviceCredentialEnrollmentPolicy.shouldReuseExistingKey(
                isMarkedEnrolled: false,
                hasExistingKey: true
            )
        )
    }
}
