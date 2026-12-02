package ir.dorehami.app.auth

import kotlinx.coroutines.delay

/**
 * فقط برای نسخهٔ debug (بدون سرور): کد تأیید همیشه 123456 است. در نسخهٔ release هرگز استفاده نمی‌شود
 * (انتخاب در MainActivity با بررسی FLAG_DEBUGGABLE).
 */
class FakeAuthRepository : AuthRepository {
    override suspend fun requestOtp(phone: String) {
        delay(300)
    }

    override suspend fun verifyOtp(phone: String, code: String): String {
        delay(300)
        if (code != "123456") throw AuthException(AuthErrors.message("OTP_INVALID", 200, ""))
        return "fake-onboarding-token"
    }

    override suspend fun completeOnboarding(onboardingToken: String, profile: OnboardingProfile): AuthSession {
        delay(300)
        return AuthSession("fake-access", "fake-refresh", "${profile.firstName} ${profile.lastName}".trim())
    }

    override suspend fun loginWithPassword(phone: String, password: String): AuthSession {
        delay(300)
        if (password.isEmpty()) throw AuthException(AuthErrors.message("INVALID_CREDENTIALS", 401, ""))
        return AuthSession("fake-access", "fake-refresh", "کاربر آزمایشی")
    }
}
