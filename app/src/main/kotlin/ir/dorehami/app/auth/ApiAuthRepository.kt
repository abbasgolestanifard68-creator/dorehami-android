package ir.dorehami.app.auth

import android.content.Context
import ir.dorehami.app.data.DeviceIdentity
import ir.dorehami.app.net.Api
import ir.dorehami.app.net.ApiResult
import org.json.JSONObject

/**
 * مسیرها و شکل پاسخ‌ها را با مستندات مخزن هماهنگ کرده‌ام ولی هنوز همه‌شان نهایی نیستند:
 * - /auth/otp/request و /auth/otp/verify: همان‌طور که در نمونهٔ NestJS (docs/OTP_AUTH_PILOT_API.md) پیاده شده (شماره به شکل 09...، پاسخ verify: {verified, onboardingToken}).
 * - /auth/onboarding/complete و /auth/login/password: طبق طرح مصوب رمز+بیومتریک، هنوز در بک‌اند پیاده نشده‌اند؛ نام مسیر و
 *   اینکه onboardingToken در بدنه می‌رود فرض من است. همه مسیرها در یک جا (Paths) هستند تا تغییرشان ساده باشد.
 */
class ApiAuthRepository(private val context: Context) : AuthRepository {

    private object Paths {
        const val OTP_REQUEST = "/auth/otp/request"
        const val OTP_VERIFY = "/auth/otp/verify"
        const val ONBOARDING_COMPLETE = "/auth/onboarding/complete"
        const val LOGIN_PASSWORD = "/auth/login/password"
    }

    private fun device(): JSONObject = JSONObject()
        .put("installationId", DeviceIdentity.installationId(context))
        .put("platform", "android")
        .put("appVersion", "0.1.0")

    override suspend fun requestOtp(phone: String) {
        ok(Api.post(Paths.OTP_REQUEST, JSONObject().put("phone", phone)))
    }

    override suspend fun verifyOtp(phone: String, code: String): String {
        val json = ok(Api.post(Paths.OTP_VERIFY, JSONObject().put("phone", phone).put("code", code)))
        if (!json.optBoolean("verified", false)) throw AuthException(AuthErrors.message("OTP_INVALID", 200, ""))
        val token = json.optString("onboardingToken")
        if (token.isBlank()) throw AuthException(INVALID_RESPONSE)
        return token
    }

    override suspend fun completeOnboarding(onboardingToken: String, profile: OnboardingProfile): AuthSession {
        val body = JSONObject()
            .put("onboardingToken", onboardingToken)
            .put("firstName", profile.firstName)
            .put("lastName", profile.lastName)
            .put("username", profile.username)
            .put("birthDate", profile.birthDateIso)
            .put("gender", profile.gender)
            .put("password", profile.password)
            .put("acceptTerms", true)
            .put("device", device())
        profile.instagramId?.let { body.put("instagramId", it) }
        return session(ok(Api.post(Paths.ONBOARDING_COMPLETE, body)), "${profile.firstName} ${profile.lastName}".trim())
    }

    override suspend fun loginWithPassword(phone: String, password: String): AuthSession {
        val body = JSONObject().put("phone", phone).put("password", password).put("device", device())
        return session(ok(Api.post(Paths.LOGIN_PASSWORD, body)), "")
    }

    private fun ok(result: ApiResult): JSONObject = when (result) {
        is ApiResult.Ok -> result.json
        is ApiResult.Fail -> throw AuthException(AuthErrors.message(result.code, result.status, result.message))
    }

    private fun session(json: JSONObject, fallbackName: String): AuthSession {
        val tokens = json.optJSONObject("tokens") ?: throw AuthException(INVALID_RESPONSE)
        val access = tokens.optString("accessToken")
        val refresh = tokens.optString("refreshToken")
        if (access.isBlank() || refresh.isBlank()) throw AuthException(INVALID_RESPONSE)
        val user = json.optJSONObject("user")
        val name = listOf(user?.optString("firstName").orEmpty(), user?.optString("lastName").orEmpty())
            .filter { it.isNotBlank() && it != "null" }
            .joinToString(" ")
            .ifBlank { fallbackName }
        return AuthSession(access, refresh, name)
    }

    private companion object {
        const val INVALID_RESPONSE = "پاسخ سرور نامعتبر بود."
    }
}
