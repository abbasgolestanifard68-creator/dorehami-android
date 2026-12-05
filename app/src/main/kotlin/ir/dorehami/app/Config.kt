package ir.dorehami.app

object Config {
    /** آدرس سرور. تا خرید سرور و تنظیم دامنه، ورود و ثبت‌نام خطای اتصال می‌دهد. */
    const val API_BASE = "https://api.dorehami405.ir"
    /** فعال‌سازی فقط پس از میزبانی API و اجرای migrationها. */
    const val USE_FAKE_CHAT = true
    /** Enable only after the friendship API migration is deployed to a non-production test environment. */
    const val USE_FRIENDS_API = false
}
