package ir.dorehami.app

object Config {
    /** آدرس سرور. تا خرید سرور و تنظیم دامنه، ورود و ثبت‌نام خطای اتصال می‌دهد. */
    const val API_BASE = "https://api.dorehami405.ir"

    /** فقط در build نوع Debug اجازه استفاده از داده نمونه چت را می‌دهد. */
    const val USE_FAKE_CHAT = true
    /** فقط پس از HTTPS staging و E2E کامل چت روشن شود. */
    const val USE_CHAT_API = false
    /** فعال‌سازی Stories فقط پس از storage خصوصی، scanner واقعی و E2E امنیتی. */
    const val USE_STORIES_API = false
    /** فعال‌سازی فقط پس از استقرار API دوستان در محیط آزمایشی و موفقیت E2E. */
    const val USE_FRIENDS_API = false
}
