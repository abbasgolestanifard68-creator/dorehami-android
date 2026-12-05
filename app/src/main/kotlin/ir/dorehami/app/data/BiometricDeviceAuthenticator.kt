package ir.dorehami.app.data

import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import java.security.Signature

/**
 * Signs a challenge supplied by the backend. A successful prompt is not itself
 * authentication: the server must verify this signature and issue the session.
 */
class BiometricDeviceAuthenticator(
    private val activity: FragmentActivity,
    private val keys: DeviceKeyManager = DeviceKeyManager(),
) {
    fun signChallenge(
        challenge: ByteArray,
        onSigned: (signatureBase64: String, publicKeyBase64: String) -> Unit,
        onFailure: (message: String) -> Unit,
    ) {
        if (challenge.isEmpty()) {
            onFailure("درخواست تأیید سرور معتبر نیست.")
            return
        }

        val manager = BiometricManager.from(activity)
        if (manager.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG) != BiometricManager.BIOMETRIC_SUCCESS) {
            onFailure("روش زیست‌سنجی قوی در این دستگاه در دسترس نیست.")
            return
        }

        try {
            val signature = keys.prepareSignature()
            val prompt = BiometricPrompt(
                activity,
                ContextCompat.getMainExecutor(activity),
                object : BiometricPrompt.AuthenticationCallback() {
                    override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                        onFailure(errString.toString())
                    }

                    override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                        val authenticatedSignature: Signature = result.cryptoObject?.signature
                            ?: run {
                                onFailure("تأیید رمزنگاری‌شده دستگاه دریافت نشد.")
                                return
                            }
                        try {
                            val signed = keys.signAuthenticatedChallenge(authenticatedSignature, challenge)
                            onSigned(signed, keys.publicKeyBase64())
                        } catch (_: Exception) {
                            onFailure("امضای امن دستگاه انجام نشد.")
                        }
                    }
                },
            )
            val promptInfo = BiometricPrompt.PromptInfo.Builder()
                .setTitle("تأیید هویت دورهمی")
                .setSubtitle("برای امضای امن درخواست ورود، هویت خود را با روش زیست‌سنجی دستگاه تأیید کنید.")
                .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
                .setNegativeButtonText("انصراف")
                .build()
            prompt.authenticate(promptInfo, BiometricPrompt.CryptoObject(signature))
        } catch (_: Exception) {
            onFailure("کلید امن دستگاه آماده نیست؛ دوباره تلاش کنید.")
        }
    }
}
