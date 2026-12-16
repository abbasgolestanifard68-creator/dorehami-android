import XCTest
@testable import Dorehami

final class ValidatorsTests: XCTestCase {
    func testPersianAndArabicDigits() {
        XCTAssertEqual(Validators.normalizeDigits("۱۲۳۴۵۶"), "123456")
        XCTAssertEqual(Validators.normalizeDigits("١٢٣٤٥٦"), "123456")
    }

    func testUsernameContract() {
        XCTAssertTrue(Validators.isValidUsername("dorehami_user"))
        XCTAssertTrue(Validators.isValidUsername("user123"))
        XCTAssertFalse(Validators.isValidUsername("ab"))
        XCTAssertFalse(Validators.isValidUsername("user.name"))
        XCTAssertFalse(Validators.isValidUsername("نام_کاربری"))
        XCTAssertFalse(Validators.isValidUsername("user name"))
        XCTAssertFalse(Validators.isValidUsername("a".repeating(31)))
    }

    func testPasswordLengthMatchesBackendContract() {
        XCTAssertTrue(Validators.isStrongPassword("123456789012"))
        XCTAssertTrue(Validators.isStrongPassword("رمز عبور طولانی۱۲۳"))
        XCTAssertFalse(Validators.isStrongPassword("short"))
        XCTAssertFalse(Validators.isStrongPassword("a".repeating(129)))
    }

    func testBirthDate() {
        XCTAssertEqual(Validators.normalizeBirthDate("۲۰۰۰-۰۵-۲۱"), "2000-05-21")
        XCTAssertEqual(Validators.normalizeBirthDate("2000/05/21"), "2000-05-21")
        XCTAssertNil(Validators.normalizeBirthDate("2000-13-01"))
        XCTAssertNil(Validators.normalizeBirthDate("2999-01-01"))
        XCTAssertNil(Validators.normalizeBirthDate("abc"))
    }
}

private extension String {
    func repeating(_ count: Int) -> String {
        String(repeating: self, count: count)
    }
}
