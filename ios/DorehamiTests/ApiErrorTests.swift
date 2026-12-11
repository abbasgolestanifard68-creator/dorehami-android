import XCTest
@testable import Dorehami

final class ApiErrorTests: XCTestCase {
    func testKnownCodesAreTranslated() {
        XCTAssertEqual(Api.errorMessage(code: "username_taken", status: 409, serverMessage: "x"), "این نام کاربری قبلاً گرفته شده است.")
        XCTAssertEqual(Api.errorMessage(code: "AGE_RESTRICTED", status: 403, serverMessage: ""), "ثبت‌نام فقط برای افراد ۱۸ سال به بالا امکان‌پذیر است.")
    }

    func testFallbacks() {
        XCTAssertTrue(Api.errorMessage(code: "other", status: 429, serverMessage: "x").contains("تعداد درخواست"))
        XCTAssertTrue(Api.errorMessage(code: "other", status: 503, serverMessage: "").contains("سرویس موقتاً"))
        XCTAssertEqual(Api.errorMessage(code: "other", status: 400, serverMessage: "پیام سرور"), "پیام سرور")
        XCTAssertEqual(Api.errorMessage(code: "other", status: 400, serverMessage: "  "), "خطایی رخ داد؛ دوباره تلاش کنید.")
    }
}
