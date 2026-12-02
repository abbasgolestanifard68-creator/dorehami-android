package ir.dorehami.app.auth

/** نتیجهٔ ورود یا ساخت حساب موفق. */
data class AuthSession(val accessToken: String, val refreshToken: String, val displayName: String)

/** اطلاعات پروفایل و رمز که بعد از تأیید شماره به سرور می‌روند. */
data class OnboardingProfile(
    val firstName: String,
    val lastName: String,
    val username: String,
    /** تاریخ میلادی YYYY-MM-DD */
    val birthDateIso: String,
    /** male | female | unspecified */
    val gender: String,
    val password: String,
    val instagramId: String?,
)

/** خطای قابل نمایش به کاربر. */
class AuthException(message: String) : Exception(message)

/**
 * جریان مصوب (طبق مستندات مخزن): تأیید شماره با کد یک‌بارمصرف ← تکمیل پروفایل و ساخت رمز ←
 * ورودهای بعدی با شماره + رمز. بیومتریک هنوز پیاده نشده است.
 */
interface AuthRepository {
    /** کد یک‌بارمصرف را به شماره به شکل 09123456789 می‌فرستد. */
    suspend fun requestOtp(phone: String)

    /** کد را تأیید می‌کند و توکن یک‌بارمصرف تکمیل حساب (onboarding) را برمی‌گرداند. */
    suspend fun verifyOtp(phone: String, code: String): String

    suspend fun completeOnboarding(onboardingToken: String, profile: OnboardingProfile): AuthSession

    suspend fun loginWithPassword(phone: String, password: String): AuthSession
}

/** تبدیل کد خطای سرور به متن فارسی. کدهای ناشناخته از پیام خود سرور استفاده می‌کنند. */
object AuthErrors {
    fun message(code: String, status: Int, fallback: String): String = when (code.uppercase()) {
        "VALIDATION_ERROR" -> "اطلاعات واردشده را بررسی کنید."
        "OTP_INVALID" -> "کد واردشده صحیح نیست."
        "OTP_EXPIRED" -> "مهلت کد تمام شده است؛ کد تازه بگیرید."
        "OTP_RATE_LIMITED" -> "تعداد درخواست‌ها زیاد است؛ کمی بعد دوباره تلاش کنید."
        "AGE_RESTRICTED" -> "ثبت‌نام فقط برای افراد ۱۸ سال به بالا امکان‌پذیر است."
        "SESSION_ALREADY_ACTIVE" -> "برای ورود، ابتدا باید نشست فعال قبلی پایان یابد."
        "ACCOUNT_LOCKED" -> "حساب شما موقتاً قفل شده است؛ بعداً دوباره تلاش کنید."
        "INVALID_CREDENTIALS" -> "شماره یا رمز عبور اشتباه است."
        "USERNAME_TAKEN" -> "این نام کاربری قبلاً گرفته شده است."
        "PHONE_TAKEN" -> "این شماره قبلاً ثبت‌نام کرده است."
        else -> when {
            status == 429 -> "تعداد درخواست‌ها زیاد است؛ کمی بعد دوباره تلاش کنید."
            status == 503 -> "سرویس موقتاً در دسترس نیست؛ کمی بعد دوباره تلاش کنید."
            fallback.isNotBlank() -> fallback
            else -> "خطایی رخ داد. دوباره تلاش کنید."
        }
    }
}
