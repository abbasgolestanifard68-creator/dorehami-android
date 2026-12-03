package ir.dorehami.app

object Config {
    /** آدرس سرور. تا خرید سرور و تنظیم دامنه، ورود و ثبت‌نام خطای اتصال می‌دهد. */
    const val API_BASE = "https://api.dorehami405.ir"

    /** تا آماده شدن API چت، رابط روی داده نمونه کار می‌کند. با آماده شدن بک‌اند false شود. */
    const val USE_FAKE_CHAT = true

    /**
     * فقط در نسخهٔ debug: ورود و ثبت‌نام آزمایشی بدون سرور (کد تأیید 123456).
     * در نسخهٔ release همیشه API واقعی استفاده می‌شود. با آماده شدن بک‌اند این را false کنید.
     */
    const val USE_FAKE_AUTH = true
}
