import XCTest
@testable import Dorehami

final class ValidatorsTests: XCTestCase {
    private func utcDate(_ y: Int, _ m: Int, _ d: Int) -> Date {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "UTC")!
        return cal.date(from: DateComponents(year: y, month: m, day: d))!
    }

    func testPersianAndArabicDigits() {
        XCTAssertEqual(Validators.normalizeDigits("۰۹۱۲۳"), "09123")
        XCTAssertEqual(Validators.normalizeDigits("٠٩١٢٣"), "09123")
    }

    func testUsernameInstagramAndInstallationId() {
        XCTAssertTrue(Validators.isValidUsername("dorehami_user"))
        XCTAssertFalse(Validators.isValidUsername("ab"))
        XCTAssertFalse(Validators.isValidUsername(String(repeating: "a", count: 31)))
        XCTAssertFalse(Validators.isValidUsername("ali.reza"))
        XCTAssertTrue(Validators.isValidInstagram("dorehami.app_1"))
        XCTAssertFalse(Validators.isValidInstagram("bad id"))
        XCTAssertTrue(Validators.isValidInstallationId("2f0f8b25-2c7d-4c7f-9f2d-2f7e4c9f8c1a"))
        XCTAssertFalse(Validators.isValidInstallationId("short"))
    }

    func testPasswordRule() {
        XCTAssertTrue(Validators.isStrongPassword("Abcdefghij1!"))
        XCTAssertFalse(Validators.isStrongPassword("Abcdefg1!")) // کوتاه
        XCTAssertFalse(Validators.isStrongPassword("abcdefghij1!")) // بدون حرف بزرگ
        XCTAssertFalse(Validators.isStrongPassword("ABCDEFGHIJ1!")) // بدون حرف کوچک
        XCTAssertFalse(Validators.isStrongPassword("Abcdefghijk!")) // بدون عدد
        XCTAssertFalse(Validators.isStrongPassword("Abcdefghijk1")) // بدون علامت
        XCTAssertFalse(Validators.isStrongPassword("Abcdefghij۱!!")) // عدد فارسی
        XCTAssertFalse(Validators.isStrongPassword(String(repeating: "A", count: 129) + "a1!"))
    }

    func testIsoDates() {
        let now = utcDate(2026, 12, 7)
        XCTAssertNotNil(Validators.parseIsoDate("2000-05-21", now: now))
        XCTAssertNil(Validators.parseIsoDate("2000-02-30", now: now))
        XCTAssertNil(Validators.parseIsoDate("2999-01-01", now: now))
        XCTAssertNil(Validators.parseIsoDate("abc", now: now))
        XCTAssertNil(Validators.parseIsoDate("۲۰۰۰-۰۵-۲۱", now: now)) // فقط ارقام انگلیسی
    }

    func testAgeBoundary() {
        let now = utcDate(2026, 12, 7)
        XCTAssertTrue(Validators.isAtLeastAge("2008-12-07", minAge: 18, now: now))
        XCTAssertFalse(Validators.isAtLeastAge("2008-12-08", minAge: 18, now: now))
        XCTAssertFalse(Validators.isAtLeastAge("garbage", minAge: 18, now: now))
    }
}
