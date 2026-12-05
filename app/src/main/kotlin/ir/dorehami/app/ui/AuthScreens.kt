package ir.dorehami.app.ui

import android.util.Base64
import androidx.biometric.BiometricManager
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import ir.dorehami.app.R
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
import kotlinx.coroutines.launch
import org.json.JSONObject

private data class PendingLogin(
    val accessToken: String,
    val refreshToken: String,
    val name: String,
)

private fun errorText(f: ApiResult.Fail): String = when (f.code) {
    "VALIDATION_ERROR" -> "اطلاعات واردشده را بررسی کنید."
    "INVALID_CREDENTIALS", "UNAUTHORIZED" -> "نام کاربری یا رمز عبور صحیح نیست."
    "INVALID_DEVICE_PROOF" -> "ورود با اثر انگشت تأیید نشد؛ با رمز عبور وارد شوید."
    "ACCOUNT_TEMPORARILY_LOCKED" -> "به دلیل سه تلاش ناموفق، ورود موقتاً قفل شده است."
    "SESSION_ALREADY_ACTIVE" -> "این حساب در دستگاه دیگری نشست فعال دارد. ابتدا از آن دستگاه خارج شوید."
    "RATE_LIMITED" -> "تعداد درخواست‌ها بیش از حد مجاز است. کمی بعد دوباره تلاش کنید."
    "TERMS_ACCEPTANCE_REQUIRED" -> "برای ساخت حساب، پذیرش قوانین و مقررات نسخه جاری الزامی است."
    "OTP_PROVIDER_NOT_CONFIGURED", "OTP_VERIFICATION_NOT_CONFIGURED" -> "این مسیر قدیمی احراز هویت فعال نیست؛ از ثبت‌نام با نام کاربری و رمز عبور استفاده کنید."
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
        Image(
            painter = painterResource(R.mipmap.ic_launcher_round),
            contentDescription = "لوگوی دورهمی",
            contentScale = ContentScale.Fit,
            modifier = Modifier.size(104.dp),
        )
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
                    label = { Text("نام کاربری") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Text),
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
                            val body = JSONObject()
                                .put("username", id.trim())
                                .put("password", pass)
                                .put("installationId", installationId)
                            handleAuth(
                                    Api.post("/auth/username/login", body),
                                    { access, refresh, name ->
                                        if (biometricAvailable && !deviceKeyReady && activity != null) {
                                            pendingLogin = PendingLogin(access, refresh, name)
                                            showEnrollmentOffer = true
                                        } else {
                                            onLoggedIn(access, refresh, name)
                                        }
                                    },
                            ) { error = it }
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
                                val challengeResult = Api.post(
                                    "/auth/device-login/challenge",
                                    JSONObject().put("username", id.trim()).put("installationId", installationId),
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
                    ) { Text(if (busy) "در حال بررسی…" else "ورود زیست‌سنجی") }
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
            title = { Text("فعال‌سازی ورود زیست‌سنجی") },
            text = { Text("می‌خواهید این دستگاه را برای ورود سریع و امن با اثر انگشت یا تشخیص چهره ثبت کنید؟ روش‌های قابل استفاده به قابلیت‌های امنیتی گوشی بستگی دارد. رمز عبور همچنان روش جایگزین شما خواهد بود.") },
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
fun RegisterScreen(installationId: String, onBack: () -> Unit) {
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var confirmPassword by remember { mutableStateOf("") }
    var dateOfBirth by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var success by remember { mutableStateOf(false) }
    var termsAccepted by remember { mutableStateOf(false) }
    var showTerms by remember { mutableStateOf(false) }
    val context = LocalContext.current
    val termsText = remember {
        runCatching {
            context.resources.openRawResource(R.raw.terms_of_service_fa).bufferedReader(Charsets.UTF_8).use { it.readText() }
        }.getOrElse { "متن قوانین در حال حاضر در دسترس نیست. لطفاً بعداً دوباره تلاش کنید." }
    }
    val scope = rememberCoroutineScope()

    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 24.dp, vertical = 28.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Image(
            painter = painterResource(R.mipmap.ic_launcher_round),
            contentDescription = "لوگوی دورهمی",
            contentScale = ContentScale.Fit,
            modifier = Modifier.size(96.dp),
        )
        Spacer(Modifier.height(18.dp))
        Text("ساخت حساب دورهمی", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(8.dp))
        Text(
            "با نام کاربری و رمز عبور ثبت‌نام کن؛ نیازی به شماره موبایل یا کد پیامکی نیست.",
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
                OutlinedTextField(
                    username, { username = it },
                    label = { Text("نام کاربری (انگلیسی)") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Text),
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(10.dp))
                OutlinedTextField(
                    password, { password = it },
                    label = { Text("رمز عبور (حداقل ۱۲ کاراکتر)") },
                    singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(10.dp))
                OutlinedTextField(
                    confirmPassword, { confirmPassword = it },
                    label = { Text("تکرار رمز عبور") },
                    singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(10.dp))
                OutlinedTextField(
                    dateOfBirth, { dateOfBirth = it },
                    label = { Text("تاریخ تولد (میلادی: YYYY-MM-DD)") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Text),
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth(),
                )
                Text(
                    "تاریخ تولد فقط برای بررسی شرط سنی ۱۸ سال در سرور استفاده می‌شود و روش ورود به حساب نیست.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 8.dp),
                )
                Spacer(Modifier.height(14.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(
                        checked = termsAccepted,
                        onCheckedChange = { termsAccepted = it },
                        enabled = !busy && !success,
                    )
                    Column(Modifier.weight(1f)) {
                        Text("قوانین و مقررات دورهمی را می‌پذیرم", style = MaterialTheme.typography.bodyMedium)
                        TextButton(
                            onClick = { showTerms = true },
                            contentPadding = PaddingValues(0.dp),
                        ) {
                            Text("مطالعه قوانین و مقررات نسخه ۱.۰")
                        }
                    }
                }
                error?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(top = 10.dp)) }
                if (success) {
                    Text("حساب ساخته شد. اکنون با نام کاربری و رمز عبور وارد شو.", color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(top = 10.dp))
                }
                Spacer(Modifier.height(18.dp))
                Button(
                    enabled = !busy && !success && username.isNotBlank() && password.length >= 12 && confirmPassword.isNotEmpty() && dateOfBirth.isNotBlank() && termsAccepted,
                    onClick = {
                        error = null
                        if (!username.matches(Regex("^[A-Za-z0-9_]{3,30}$"))) {
                            error = "نام کاربری باید ۳ تا ۳۰ حرف انگلیسی، عدد یا زیرخط باشد."
                            return@Button
                        }
                        if (password != confirmPassword) {
                            error = "تکرار رمز عبور با رمز اصلی یکسان نیست."
                            return@Button
                        }
                        if (!dateOfBirth.matches(Regex("^\\d{4}-\\d{2}-\\d{2}$"))) {
                            error = "تاریخ تولد را با قالب YYYY-MM-DD وارد کن."
                            return@Button
                        }
                        busy = true
                        scope.launch {
                            val result = Api.post(
                                "/auth/register",
                                JSONObject()
                                    .put("username", username.trim())
                                    .put("password", password)
                                    .put("dateOfBirth", dateOfBirth.trim())
                                    .put("installationId", installationId)
                                    .put("termsAccepted", true)
                                    .put("termsVersion", "1.0"),
                            )
                            when (result) {
                                is ApiResult.Ok -> success = true
                                is ApiResult.Fail -> error = when (result.code) {
                                    "USERNAME_UNAVAILABLE" -> "این نام کاربری قبلاً انتخاب شده است."
                                    "AGE_REQUIREMENT_NOT_MET" -> "برای ساخت حساب باید حداقل ۱۸ سال داشته باشی."
                                    else -> result.message
                                }
                            }
                            busy = false
                        }
                    },
                    modifier = Modifier.fillMaxWidth().height(50.dp),
                    shape = RoundedCornerShape(14.dp),
                ) { Text(if (busy) "در حال ساخت حساب…" else "ساخت حساب") }
            }
        }
        Spacer(Modifier.height(24.dp))
        Button(onClick = onBack, modifier = Modifier.fillMaxWidth().height(50.dp), shape = RoundedCornerShape(14.dp)) {
            Text(if (success) "رفتن به صفحه ورود" else "بازگشت به ورود")
        }
    }

    if (showTerms) {
        AlertDialog(
            onDismissRequest = { showTerms = false },
            title = { Text("قوانین و مقررات دورهمی — نسخه ۱.۰") },
            text = {
                Column(
                    Modifier
                        .heightIn(max = 480.dp)
                        .verticalScroll(rememberScrollState())
                        .padding(end = 4.dp),
                ) {
                    Text(termsText, style = MaterialTheme.typography.bodyMedium)
                }
            },
            confirmButton = {
                TextButton(onClick = { showTerms = false }) { Text("بستن") }
            },
        )
    }
}
