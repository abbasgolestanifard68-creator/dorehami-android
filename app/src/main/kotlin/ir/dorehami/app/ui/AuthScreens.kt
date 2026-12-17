package ir.dorehami.app.ui

import android.content.Context
import android.content.ContextWrapper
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
import org.json.JSONArray
import ir.dorehami.app.util.Jalali

private tailrec fun Context.findFragmentActivity(): FragmentActivity? = when (this) {
    is FragmentActivity -> this
    is ContextWrapper -> baseContext.findFragmentActivity()
    else -> null
}

private data class PendingLogin(
    val accessToken: String,
    val refreshToken: String,
    val name: String,
    val username: String,
)

private fun errorText(f: ApiResult.Fail): String = when (f.code) {
    "VALIDATION_ERROR" -> "اطلاعات واردشده را بررسی کنید."
    "INVALID_CREDENTIALS", "UNAUTHORIZED" -> "نام کاربری یا رمز عبور صحیح نیست."
    "INVALID_DEVICE_PROOF" -> "ورود با اثر انگشت تأیید نشد؛ با رمز عبور وارد شوید."
    "ACCOUNT_TEMPORARILY_LOCKED" -> "به دلیل سه تلاش ناموفق، ورود موقتاً قفل شده است."
    "SESSION_ALREADY_ACTIVE" -> "این حساب در دستگاه دیگری نشست فعال دارد. ابتدا از آن دستگاه خارج شوید."
    "RATE_LIMITED" -> "تعداد درخواست‌ها بیش از حد مجاز است. کمی بعد دوباره تلاش کنید."
    "TERMS_ACCEPTANCE_REQUIRED" -> "برای ساخت حساب، پذیرش قوانین و مقررات نسخه جاری الزامی است."
    "USERNAME_UNAVAILABLE" -> "این نام کاربری قبلاً انتخاب شده است."
    "INSTAGRAM_ID_UNAVAILABLE" -> "این آیدی اینستاگرام قبلاً ثبت شده است."
    else -> f.message
}

private fun userName(json: JSONObject): String {
    val u = json.optJSONObject("user")
    val first = u?.optString("firstName").orEmpty().ifBlank { json.optString("firstName") }
    val last = u?.optString("lastName").orEmpty().ifBlank { json.optString("lastName") }
    return (first + " " + last).trim().ifBlank { json.optString("username", "کاربر دورهمی") }
}

private fun handleAuth(r: ApiResult, onOk: (String, String, String, String) -> Unit, onErr: (String) -> Unit) {
    when (r) {
        is ApiResult.Ok -> {
            val access = r.json.optString("accessToken")
            val refresh = r.json.optString("refreshToken")
            if (access.isBlank() || refresh.isBlank()) onErr("پاسخ سرور نامعتبر بود.")
            else onOk(access, refresh, userName(r.json), r.json.optString("username").ifBlank { r.json.optJSONObject("user")?.optString("username").orEmpty() })
        }
        is ApiResult.Fail -> onErr(errorText(r))
    }
}

@Composable
fun LoginScreen(onLoggedIn: (String, String, String, String) -> Unit, installationId: String, onRegister: () -> Unit, onDemo: (() -> Unit)? = null) {
    var id by remember { mutableStateOf("") }
    var pass by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var pendingLogin by remember { mutableStateOf<PendingLogin?>(null) }
    var showEnrollmentOffer by remember { mutableStateOf(false) }
    var enrolling by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val activity = context.findFragmentActivity()
    val keyManager = remember(id.trim().lowercase()) { DeviceKeyManager(id.trim().lowercase()) }
    var deviceKeyReady by remember(id.trim().lowercase()) { mutableStateOf(keyManager.hasKey()) }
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
            onLoggedIn(auth.accessToken, auth.refreshToken, auth.name, auth.username)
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

                BiometricDeviceAuthenticator(activity, DeviceKeyManager(auth.username)).signChallenge(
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
                                DeviceKeyManager(auth.username).deleteKey()
                                deviceKeyReady = false
                            }
                            enrolling = false
                            finishPendingLogin()
                        }
                    },
                    onFailure = {
                        // Enrollment is optional; remove the new, not-yet-registered key.
                        DeviceKeyManager(auth.username).deleteKey()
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
                                    { access, refresh, name, username ->
                                        if (biometricAvailable && !deviceKeyReady && activity != null) {
                                            pendingLogin = PendingLogin(access, refresh, name, username.ifBlank { id.trim().lowercase() })
                                            showEnrollmentOffer = true
                                        } else {
                                            onLoggedIn(access, refresh, name, username.ifBlank { id.trim().lowercase() })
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
                                            handleAuth(verifyResult, { access, refresh, name, username -> onLoggedIn(access, refresh, name, username.ifBlank { id.trim().lowercase() }) }) { error = it }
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
                onDemo?.let {
                    Spacer(Modifier.height(6.dp))
                    OutlinedButton(onClick = it, modifier = Modifier.fillMaxWidth().height(46.dp)) {
                        Text("ورود آزمایشی (فقط نسخه debug)")
                    }
                }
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
fun RegisterScreen(installationId: String, initialReferralCode: String? = null, onBack: () -> Unit) {
    var firstName by remember { mutableStateOf("") }
    var lastName by remember { mutableStateOf("") }
    var username by remember { mutableStateOf("") }
    var instagramId by remember { mutableStateOf("") }
    var referralCode by remember(initialReferralCode) { mutableStateOf(initialReferralCode.orEmpty()) }
    var bio by remember { mutableStateOf("") }
    val interestOptions = listOf(
        "sports" to "⚽ ورزش", "music" to "🎵 موسیقی", "movies" to "🎬 فیلم",
        "books" to "📚 کتاب", "travel" to "✈️ سفر", "technology" to "💻 فناوری",
        "cooking" to "🍳 آشپزی", "art" to "🎨 هنر", "gaming" to "🎮 بازی",
        "fitness" to "🏋️ تناسب", "nature" to "🌿 طبیعت", "photography" to "📷 عکاسی",
        "business" to "💼 کسب‌وکار", "education" to "🎓 آموزش", "cars" to "🚗 خودرو",
        "pets" to "🐾 حیوانات", "fashion" to "👕 مد", "food" to "☕ کافه",
        "entrepreneurship" to "🚀 کارآفرینی", "volunteering" to "🤝 اجتماعی",
    )
    var selectedInterests by remember { mutableStateOf(setOf<String>()) }
    var gender by remember { mutableStateOf("male") }
    var password by remember { mutableStateOf("") }
    var confirmPassword by remember { mutableStateOf("") }
    var jalaliBirth by remember { mutableStateOf<Triple<Int, Int, Int>?>(null) }
    val dateOfBirth = jalaliBirth?.let { Jalali.toGregorianString(it.first, it.second, it.third) } ?: ""
    var termsAccepted by remember { mutableStateOf(false) }
    var showTerms by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var success by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val context = LocalContext.current
    val termsText = remember {
        runCatching {
            context.resources.openRawResource(R.raw.terms_of_service_fa).bufferedReader(Charsets.UTF_8).use { it.readText() }
        }.getOrElse { "متن قوانین در دسترس نیست؛ ثبت‌نام را بعداً دوباره امتحان کنید." }
    }
    val scope = rememberCoroutineScope()
    val full = Modifier.fillMaxWidth()

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 24.dp, vertical = 28.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text("ساخت حساب دورهمی", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(8.dp))
        Text(
            "ثبت‌نام با نام کاربری و رمز عبور انجام می‌شود؛ شماره موبایل و کد پیامکی لازم نیست.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(Modifier.height(18.dp))
        OutlinedTextField(firstName, { firstName = it }, label = { Text("نام") }, singleLine = true, modifier = full)
        OutlinedTextField(lastName, { lastName = it }, label = { Text("نام خانوادگی") }, singleLine = true, modifier = full)
        OutlinedTextField(username, { username = it }, label = { Text("نام کاربری انگلیسی") }, singleLine = true, modifier = full)
        OutlinedTextField(instagramId, { instagramId = it }, label = { Text("آیدی اینستاگرام (اختیاری)") }, singleLine = true, modifier = full)
        OutlinedTextField(
            referralCode,
            { referralCode = it.filter { ch -> ch.isLetterOrDigit() || ch == '_' || ch == '-' }.take(32) },
            label = { Text("کد معرف (اختیاری)") },
            singleLine = true,
            modifier = full,
        )
        OutlinedTextField(
            bio, { if (it.length <= 300) bio = it },
            label = { Text("درباره من (اختیاری)") },
            placeholder = { Text("چند جمله درباره خودت بنویس…") },
            minLines = 2, maxLines = 4, modifier = full,
        )
        Text("علاقه‌مندی‌ها (حداکثر ۱۰ مورد)", style = MaterialTheme.typography.titleSmall, modifier = full.padding(top = 12.dp))
        interestOptions.chunked(2).forEach { pair ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                pair.forEach { option ->
                    FilterChip(
                        selected = option.first in selectedInterests,
                        onClick = {
                            selectedInterests = if (option.first in selectedInterests) {
                                selectedInterests - option.first
                            } else if (selectedInterests.size < 10) {
                                selectedInterests + option.first
                            } else {
                                error = "حداکثر می‌توانی ۱۰ علاقه‌مندی انتخاب کنی."
                                selectedInterests
                            }
                        },
                        label = { Text(option.second, maxLines = 1) },
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically, modifier = full) {
            RadioButton(selected = gender == "male", onClick = { gender = "male" })
            Text("مرد")
            Spacer(Modifier.width(20.dp))
            RadioButton(selected = gender == "female", onClick = { gender = "female" })
            Text("زن")
        }
        OutlinedTextField(
            password, { password = it },
            label = { Text("رمز عبور (حداقل ۱۲ نویسه)") },
            singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
            modifier = full,
        )
        OutlinedTextField(
            confirmPassword, { confirmPassword = it },
            label = { Text("تکرار رمز عبور") },
            singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
            modifier = full,
        )
        Spacer(Modifier.height(8.dp))
        JalaliDateField(jalaliBirth, { jalaliBirth = it }, modifier = full)
        Text(
            "تاریخ تولد فقط برای بررسی شرط سنی ۱۸ سال در سرور استفاده می‌شود و اطلاعات ورود نیست.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = 6.dp),
        )
        Row(verticalAlignment = Alignment.CenterVertically, modifier = full.padding(top = 12.dp)) {
            Checkbox(checked = termsAccepted, onCheckedChange = { termsAccepted = it }, enabled = !busy && !success)
            Column(Modifier.weight(1f)) {
                Text("قوانین و مقررات دورهمی را می‌پذیرم")
                TextButton(onClick = { showTerms = true }, contentPadding = PaddingValues(0.dp)) {
                    Text("مطالعه قوانین نسخه ۱.۰")
                }
            }
        }
        error?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(top = 8.dp)) }
        if (success) Text("حساب ساخته شد؛ اکنون با نام کاربری و رمز عبور وارد شو.", color = MaterialTheme.colorScheme.primary)
        Spacer(Modifier.height(14.dp))
        Button(
            enabled = !busy && !success && firstName.isNotBlank() && lastName.isNotBlank() &&
                username.isNotBlank() && password.length >= 12 && confirmPassword.isNotEmpty() &&
                dateOfBirth.isNotBlank() && termsAccepted,
            onClick = {
                error = null
                if (!username.matches(Regex("^[A-Za-z0-9_]{3,30}$"))) {
                    error = "نام کاربری باید ۳ تا ۳۰ حرف انگلیسی، عدد یا زیرخط باشد."
                    return@Button
                }
                if (!firstName.trim().matches(Regex("^.{1,80}$")) || !lastName.trim().matches(Regex("^.{1,80}$"))) {
                    error = "نام و نام خانوادگی باید بین ۱ تا ۸۰ نویسه باشند."
                    return@Button
                }
                if (password != confirmPassword) {
                    error = "تکرار رمز عبور با رمز اصلی یکسان نیست."
                    return@Button
                }
                if (instagramId.isNotBlank() && !instagramId.trim().removePrefix("@").matches(Regex("^[A-Za-z0-9._]{1,30}$"))) {
                    error = "آیدی اینستاگرام معتبر نیست."
                    return@Button
                }
                busy = true
                scope.launch {
                    val body = JSONObject()
                        .put("firstName", firstName.trim())
                        .put("lastName", lastName.trim())
                        .put("bio", bio.trim())
                        .put("interests", JSONArray(interestOptions.filter { it.first in selectedInterests }.map { it.first }))
                        .put("username", username.trim())
                        .put("gender", gender)
                        .put("password", password)
                        .put("dateOfBirth", dateOfBirth)
                        .put("installationId", installationId)
                        .put("termsAccepted", true)
                        .put("termsVersion", "1.0")
                    if (instagramId.isNotBlank()) body.put("instagramId", instagramId.trim().removePrefix("@"))
                    if (referralCode.isNotBlank()) body.put("referralCode", referralCode.trim())
                    when (val result = Api.post("/auth/register", body)) {
                        is ApiResult.Ok -> success = true
                        is ApiResult.Fail -> error = when (result.code) {
                            "USERNAME_UNAVAILABLE" -> "این نام کاربری قبلاً انتخاب شده است."
                            "INSTAGRAM_ID_UNAVAILABLE" -> "این آیدی اینستاگرام قبلاً ثبت شده است."
                            "AGE_REQUIREMENT_NOT_MET" -> "برای ساخت حساب باید حداقل ۱۸ سال داشته باشی."
                            "TERMS_ACCEPTANCE_REQUIRED" -> "پذیرش قوانین نسخه جاری الزامی است."
                            "REFERRAL_CODE_INVALID" -> "کد معرف معتبر یا فعال نیست؛ آن را بررسی کن."
                            else -> result.message
                        }
                    }
                    busy = false
                }
            },
            modifier = full.height(50.dp),
        ) { Text(if (busy) "در حال ساخت حساب…" else "ساخت حساب") }
        Spacer(Modifier.height(12.dp))
        OutlinedButton(onClick = onBack, modifier = full.height(50.dp)) {
            Text(if (success) "رفتن به صفحه ورود" else "بازگشت به ورود")
        }
    }

    if (showTerms) {
        AlertDialog(
            onDismissRequest = { showTerms = false },
            title = { Text("قوانین و مقررات دورهمی — نسخه ۱.۰") },
            text = {
                Column(Modifier.heightIn(max = 480.dp).verticalScroll(rememberScrollState()).padding(end = 4.dp)) {
                    Text(termsText, style = MaterialTheme.typography.bodyMedium)
                }
            },
            confirmButton = { TextButton(onClick = { showTerms = false }) { Text("بستن") } },
        )
    }
}
