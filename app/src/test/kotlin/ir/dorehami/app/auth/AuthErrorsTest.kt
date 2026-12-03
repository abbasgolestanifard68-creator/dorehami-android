package ir.dorehami.app.auth

import org.junit.Assert.assertEquals
import org.junit.Test

class AuthErrorsTest {
    @Test fun knownCodesAreTranslatedCaseInsensitively() {
        assertEquals("کد واردشده صحیح نیست.", AuthErrors.message("otp_invalid", 200, "x"))
        assertEquals("ثبت‌نام فقط برای افراد ۱۸ سال به بالا امکان‌پذیر است.", AuthErrors.message("AGE_RESTRICTED", 403, ""))
    }

    @Test fun statusFallbacks() {
        assertEquals("تعداد درخواست‌ها زیاد است؛ کمی بعد دوباره تلاش کنید.", AuthErrors.message("unknown", 429, "server text"))
        assertEquals("سرویس موقتاً در دسترس نیست؛ کمی بعد دوباره تلاش کنید.", AuthErrors.message("unknown", 503, ""))
    }

    @Test fun unknownCodeUsesServerMessageOrDefault() {
        assertEquals("پیام سرور", AuthErrors.message("weird", 400, "پیام سرور"))
        assertEquals("خطایی رخ داد. دوباره تلاش کنید.", AuthErrors.message("weird", 400, ""))
    }
}
