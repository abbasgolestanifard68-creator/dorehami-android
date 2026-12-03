package ir.dorehami.app.ui

import android.util.Base64
import androidx.biometric.BiometricManager
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.fragment.app.FragmentActivity
import ir.dorehami.app.data.BiometricDeviceAuthenticator
import ir.dorehami.app.data.DeviceKeyManager
import ir.dorehami.app.net.Api
import ir.dorehami.app.net.ApiResult
import ir.dorehami.app.util.Validators
import kotlinx.coroutines.launch
import org.json.JSONObject

private data class PendingLogin(
    val accessToken: String,
    val refreshToken: String,
    val name: String,
)

private fun errorText(f: ApiResult.Fail): String = when (f.code) {
    "VALIDATION_ERROR" -> "اطلاعات واردشده را بررسی کنید."
    "INVALID_CREDENTIALS", "UNAUTHORIZED" -> "شماره موبایل یا رمز عبور صحیح نیست."
    "INVALID_DEVICE_PROOF" -> "ورود با اثر انگشت تأیید نشد؛ با رمز عبور وارد شوید."
    "ACCOUNT_TEMPORARILY_LOCKED" -> "به دلیل سه تلاش ناموفق، ورود موقتاً قفل شده است."
    "SESSION_ALREADY_ACTIVE" -> "این حساب در دستگاه دیگری نشست فعال دارد. ابتدا از آن دستگاه خارج شوید."
    "RATE_LIMITED" -> "تعداد درخواست‌ها بیش از حد مجاز است. کمی بعد دوباره تلاش کنید."
    "OTP_PROVIDER_NOT_CONFIGURED" -> "ثبت‌نام تا فعال‌شدن روش امن تأیید شماره تلفن موقتاً غیرفعال است."
    else -> f.message
}

private fun userName(json: JSONObject): String {
    val u = json.optJSONObject("user") ?: return ""
    return (u.optString("firstName") + " " + u.optString("lastName")).trim()
}

private fun handleAuth(r: ApiResult, onOk: (String, String, String) -> Unit, onErr: (String) -> Unit) {
    when (r) {
        is ApiResult.Ok -> {
            val access = r.json.optString("accessToken")
            val refresh = r.json.optString("refreshToken")
            if (access.isBlank() || refresh.isBlank()) onErr("پاسخ سرور نامعتبر بود.")
            else onOk(access, refresh, userName(r.json))
        }
        is ApiResult.Fail -> onErr(errorText(r))
    }
}

@Composable
fun LoginScreen(onLoggedIn: (String, String, String) -> Unit, installationId: String, onRegister: () -> Unit) {
    var id by remember { mutableStateOf("") }
    var pass by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var pendingLogin by remember { mutableStateOf<PendingLogin?>(null) }
    var showEnrollmentOffer by remember { mutableStateOf(false) }
    var enrolling by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val activity = context as? FragmentActivity
    val keyManager = remember { DeviceKeyManager() }
    var deviceKeyReady by remember { mutableStateOf(keyManager.hasKey()) }
    val biometricAvailable = remember(activity) {
        activity?.let {
            BiometricManager.from(it).canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG) ==
                BiometricManager.BIOMETRIC_SUCCESS
        } ?: false
    }

    val finishPendingLogin: () -> Unit = {
        val auth = pendingLogin
        if (auth != null) {
            pendingLogin = null
            showEnrollmentOffer = false
            onLoggedIn(auth.accessToken, auth.refreshToken, auth.name)
        }
    }

    val startEnrollment: () -> Unit = {
        val auth = pendingLogin
        if (auth == null || activity == null) {
            finishPendingLogin()
        } else {
            enrolling = true
            scope.launch {
                val challengeResult = Api.post(
                    "/auth/device-credentials/challenge",
                    JSONObject().put("installationId", installationId),
                    auth.accessToken,
                )
                val challengeJson = (challengeResult as? ApiResult.Ok)?.json
                val challengeId = challengeJson?.optString("challengeId").orEmpty()
                val challenge = challengeJson?.optString("challenge").orEmpty()
                val challengeBytes = try {
                    Base64.decode(challenge, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
                } catch (_: Exception) {
                    byteArrayOf()
                }
                if (challengeId.isBlank() || challengeBytes.isEmpty()) {
                    enrolling = false
                    finishPendingLogin()
                    return@launch
                }

                BiometricDeviceAuthenticator(activity, keyManager).signChallenge(
                    challengeBytes,
                    onSigned = { signature, publicKey ->
                        scope.launch {
                            val registerResult = Api.post(
                                "/auth/device-credentials/register",
                                JSONObject()
                                    .put("challengeId", challengeId)
                                    .put("challenge", challenge)
                                    .put("publicKeyBase64", publicKey)
                                    .put("signatureBase64", signature),
                                auth.accessToken,
                            )
                            if (registerResult is ApiResult.Ok) {
                                deviceKeyReady = true
                            } else {
                                // Do not leave an unregistered local key that can never authenticate.
                                keyManager.deleteKey()
                                deviceKeyReady = false
                            }
                            enrolling = false
                            finishPendingLogin()
                        }
                    },
                    onFailure = {
                        // Enrollment is optional; remove the new, not-yet-registered key.
                        keyManager.deleteKey()
                        deviceKeyReady = false
                        enrolling = false
                        finishPendingLogin()
                    },
                )
            }
        }
    }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 24.dp, vertical = 28.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Surface(
            shape = RoundedCornerShape(28.dp),
            color = MaterialTheme.colorScheme.primaryContainer,
            modifier = Modifier.size(82.dp),
        ) {
            Box(contentAlignment = Alignment.Center) {
                Text("د", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.displaySmall, fontWeight = FontWeight.ExtraBold)
            }
        }
        Spacer(Modifier.height(18.dp))
        Text("دورهمی", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.headlineLarge, fontWeight = FontWeight.ExtraBold)
        Text("آدم‌ها، نزدیک‌تر از همیشه", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
        Spacer(Modifier.height(30.dp))
        Surface(
            shape = RoundedCornerShape(26.dp),
            color = MaterialTheme.colorScheme.surface,
            tonalElevation = 2.dp,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(Modifier.padding(20.dp)) {
                Text("خوش برگشتی", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                Spacer(Modifier.height(5.dp))
                Text("برای ادامه وارد حساب خودت شو", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.height(22.dp))
                OutlinedTextField(
                    id, { id = it },
                    label = { Text("شماره موبایل") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(12.dp))
                OutlinedTextField(
                    pass, { pass = it },
                    label = { Text("رمز عبور") },
                    singleLine = true,
                    shape = RoundedCornerShape(14.dp),
                    visualTransformation = PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                    modifier = Modifier.fillMaxWidth(),
                )
                error?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(top = 10.dp)) }
                Spacer(Modifier.height(18.dp))
                Button(
                    enabled = !busy && id.isNotBlank() && pass.isNotEmpty(),
                    onClick = {
                        busy = true
                        error = null
                        scope.launch {
                            val localPhone = Validators.normalizePhone(id.trim())
                            if (localPhone == null) {
                                error = "شماره موبایل معتبر نیست."
                            } else {
                                val e164 = "+98" + localPhone.drop(1)
                                val body = JSONObject()
                                    .put("phone", e164)
                                    .put("password", pass)
                                    .put("installationId", installationId)
                                handleAuth(
                                    Api.post("/auth/password/login", body),
                                    { access, refresh, name ->
                                        if (biometricAvailable && !deviceKeyReady && activity != null) {
                                            pendingLogin = PendingLogin(access, refresh, name)
                                            showEnrollmentOffer = true
                                        } else {
                                            onLoggedIn(access, refresh, name)
                                        }
                                    },
                                ) { error = it }
                            }
                            busy = false
                        }
                    },
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth().height(52.dp),
                ) { Text(if (busy) "در حال ورود…" else "ورود به دورهمی", fontWeight = FontWeight.Bold) }

                if (deviceKeyReady && biometricAvailable && activity != null) {
                    Spacer(Modifier.height(10.dp))
                    OutlinedButton(
                        enabled = !busy && id.isNotBlank(),
                        onClick = {
                            busy = true
                            error = null
                            scope.launch {
                                val localPhone = Validators.normalizePhone(id.trim())
                                if (localPhone == null) {
                                    error = "شماره موبایل معتبر نیست."
                                    busy = false
                                    return@launch
                                }
                                val e164 = "+98" + localPhone.drop(1)
                                val challengeResult = Api.post(
                                    "/auth/device-login/challenge",
                                    JSONObject().put("phone", e164).put("installationId", installationId),
                                )
                                val challengeJson = (challengeResult as? ApiResult.Ok)?.json
                                val challengeId = challengeJson?.optString("challengeId").orEmpty()
                                val challenge = challengeJson?.optString("challenge").orEmpty()
                                val challengeBytes = try {
                                    Base64.decode(challenge, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
                                } catch (_: Exception) {
                                    byteArrayOf()
                                }
                                if (challengeId.isBlank() || challengeBytes.isEmpty()) {
                                    error = if (challengeResult is ApiResult.Fail) errorText(challengeResult) else "پاسخ چالش ورود معتبر نیست."
                                    busy = false
                                    return@launch
                                }
                                BiometricDeviceAuthenticator(activity, keyManager).signChallenge(
                                    challengeBytes,
                                    onSigned = { signature, _ ->
                                        scope.launch {
                                            val verifyResult = Api.post(
                                                "/auth/device-login/verify",
                                                JSONObject()
                                                    .put("challengeId", challengeId)
                                                    .put("installationId", installationId)
                                                    .put("challenge", challenge)
                                                    .put("signatureBase64", signature),
                                            )
                                            if (verifyResult is ApiResult.Fail && verifyResult.code == "INVALID_DEVICE_PROOF") {
                                                keyManager.deleteKey()
                                                deviceKeyReady = false
                                            }
                                            handleAuth(verifyResult, onLoggedIn) { error = it }
                                            busy = false
                                        }
                                    },
                                    onFailure = {
                                        deviceKeyReady = keyManager.hasKey()
                                        error = "تأیید اثر انگشت انجام نشد؛ می‌توانید با رمز عبور وارد شوید."
                                        busy = false
                                    },
                                )
                            }
                        },
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.fillMaxWidth().height(50.dp),
                    ) { Text(if (busy) "در حال بررسی…" else "ورود با اثر انگشت") }
                }
                TextButton(onClick = onRegister, modifier = Modifier.fillMaxWidth()) { Text("ساخت حساب کاربری") }
            }
        }
        Spacer(Modifier.height(18.dp))
        Text("حریم خصوصی و امنیت حساب شما برای ما مهم است", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.labelMedium)
    }

    if (showEnrollmentOffer && pendingLogin != null) {
        AlertDialog(
            onDismissRequest = { if (!enrolling) finishPendingLogin() },
            title = { Text("فعال‌سازی ورود با اثر انگشت") },
            text = { Text("می‌خواهید این دستگاه را برای ورود سریع و امن با اثر انگشت ثبت کنید؟ رمز عبور همچنان روش جایگزین شما خواهد بود.") },
            confirmButton = {
                TextButton(enabled = !enrolling, onClick = startEnrollment) {
                    Text(if (enrolling) "در حال آماده‌سازی…" else "فعال‌سازی")
                }
            },
            dismissButton = {
                TextButton(enabled = !enrolling, onClick = finishPendingLogin) { Text("بعداً") }
            },
        )
    }
}

@Composable
fun RegisterScreen(onBack: () -> Unit) {
    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 24.dp, vertical = 28.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Surface(
            shape = RoundedCornerShape(26.dp),
            color = MaterialTheme.colorScheme.primaryContainer,
            modifier = Modifier.size(78.dp),
        ) {
            Box(contentAlignment = Alignment.Center) {
                Text("د", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.displaySmall, fontWeight = FontWeight.ExtraBold)
            }
        }
        Spacer(Modifier.height(18.dp))
        Text("به دورهمی خوش آمدی", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(8.dp))
        Text(
            "برای ساخت حساب، ابتدا باید مالکیت شماره موبایل به روش امن تأیید شود.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(Modifier.height(22.dp))
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = MaterialTheme.colorScheme.surface,
            tonalElevation = 1.dp,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(Modifier.padding(18.dp)) {
                Text("ثبت‌نام موقتاً غیرفعال است", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                Spacer(Modifier.height(8.dp))
                Text(
                    "به‌محض آماده‌شدن سرویس تأیید شماره تلفن، امکان ساخت حساب فعال می‌شود. هر شماره موبایل تأییدشده فقط به یک حساب اختصاص پیدا می‌کند.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        Spacer(Modifier.height(24.dp))
        Button(onClick = onBack, modifier = Modifier.fillMaxWidth().height(50.dp), shape = RoundedCornerShape(14.dp)) {
            Text("بازگشت به ورود")
        }
    }
}
