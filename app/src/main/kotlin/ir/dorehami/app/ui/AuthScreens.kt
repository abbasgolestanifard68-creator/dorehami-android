package ir.dorehami.app.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import ir.dorehami.app.auth.AuthRepository
import ir.dorehami.app.auth.OnboardingProfile
import ir.dorehami.app.util.Jalali
import ir.dorehami.app.util.Validators
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** اجرای یک عملیات شبکه‌ای؛ در خطا، پیام فارسی را به [onError] می‌دهد و null برمی‌گرداند. */
private suspend fun <T> attempt(onError: (String) -> Unit, block: suspend () -> T): T? = try {
    block()
} catch (e: CancellationException) {
    throw e
} catch (e: Exception) {
    onError(e.message ?: "خطای نامشخص")
    null
}

@Composable
fun LoginScreen(
    repo: AuthRepository,
    onLoggedIn: (String, String, String) -> Unit,
    onRegister: () -> Unit,
    onDemo: (() -> Unit)? = null,
) {
    var phone by remember { mutableStateOf("") }
    var pass by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text("دورهمی", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.headlineLarge)
        Spacer(Modifier.height(24.dp))
        OutlinedTextField(
            phone, { phone = it },
            label = { Text("شماره موبایل") }, singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
            modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            pass, { pass = it },
            label = { Text("رمز عبور") }, singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
            modifier = Modifier.fillMaxWidth(),
        )
        error?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(top = 8.dp)) }
        Spacer(Modifier.height(16.dp))
        Button(
            enabled = !busy && phone.isNotBlank() && pass.isNotEmpty(),
            onClick = {
                val ph = Validators.normalizePhone(phone)
                if (ph == null) {
                    error = "شماره موبایل معتبر نیست (مثلاً 09123456789)."
                } else {
                    busy = true
                    error = null
                    scope.launch {
                        val s = attempt({ error = it }) { repo.loginWithPassword(ph, pass) }
                        busy = false
                        if (s != null) onLoggedIn(s.accessToken, s.refreshToken, s.displayName)
                    }
                }
            },
            modifier = Modifier.fillMaxWidth().height(48.dp),
        ) { Text(if (busy) "…" else "ورود") }
        TextButton(onClick = onRegister, enabled = !busy) { Text("ساخت حساب جدید") }
        // فقط در نسخهٔ debug نمایش داده می‌شود؛ بدون سرور و بدون ذخیرهٔ توکن
        onDemo?.let {
            Spacer(Modifier.height(8.dp))
            OutlinedButton(onClick = it, modifier = Modifier.fillMaxWidth().height(48.dp)) { Text("ورود آزمایشی (فقط نسخه debug)") }
        }
    }
}

private enum class Step { PHONE, CODE, PROFILE }

@Composable
fun RegisterScreen(repo: AuthRepository, onLoggedIn: (String, String, String) -> Unit, onBack: () -> Unit) {
    var step by remember { mutableStateOf(Step.PHONE) }
    var phoneInput by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var onboardingToken by remember { mutableStateOf("") }
    var first by remember { mutableStateOf("") }
    var last by remember { mutableStateOf("") }
    var username by remember { mutableStateOf("") }
    var pass by remember { mutableStateOf("") }
    var insta by remember { mutableStateOf("") }
    var birthJalali by remember { mutableStateOf<Triple<Int, Int, Int>?>(null) }
    var gender by remember { mutableStateOf<String?>(null) }
    var terms by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val full = Modifier.fillMaxWidth()
    // کاربر تاریخ شمسی انتخاب می‌کند؛ برای سرور به میلادی تبدیل می‌شود
    val birthIso = birthJalali?.let { Jalali.toGregorianString(it.first, it.second, it.third) }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text("ساخت حساب دورهمی", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.headlineMedium)
        Spacer(Modifier.height(16.dp))

        when (step) {
            Step.PHONE -> {
                Text("ابتدا شماره موبایلت را تأیید می‌کنیم. کد یک‌بارمصرف برای شما ارسال می‌شود.", style = MaterialTheme.typography.bodySmall)
                Spacer(Modifier.height(8.dp))
                OutlinedTextField(
                    phoneInput, { phoneInput = it },
                    label = { Text("شماره موبایل") }, singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone), modifier = full,
                )
            }
            Step.CODE -> {
                Text("کد تأیید ارسال‌شده به ${Jalali.toPersianDigits(phone)} را وارد کنید.")
                Spacer(Modifier.height(8.dp))
                OutlinedTextField(
                    code, { code = Validators.normalizeDigits(it).filter(Char::isDigit).take(6) },
                    label = { Text("کد یک‌بارمصرف") }, singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword), modifier = full,
                )
                TextButton(onClick = { step = Step.PHONE; code = ""; error = null }, enabled = !busy) { Text("اصلاح شماره موبایل") }
            }
            Step.PROFILE -> {
                OutlinedTextField(first, { first = it }, label = { Text("نام") }, singleLine = true, modifier = full)
                OutlinedTextField(last, { last = it }, label = { Text("نام خانوادگی") }, singleLine = true, modifier = full)
                OutlinedTextField(username, { username = it }, label = { Text("نام کاربری (انگلیسی، ۳ تا ۲۰ نویسه)") }, singleLine = true, modifier = full)
                OutlinedTextField(
                    pass, { pass = it },
                    label = { Text("رمز عبور") }, singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password), modifier = full,
                )
                PasswordRules(pass)
                Spacer(Modifier.height(8.dp))
                JalaliDateField(birthJalali, { birthJalali = it }, modifier = full)
                Spacer(Modifier.height(8.dp))
                OutlinedTextField(insta, { insta = it }, label = { Text("آیدی اینستاگرام (اختیاری)") }, singleLine = true, modifier = full)
                Text("جنسیت", style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 8.dp))
                Row(verticalAlignment = Alignment.CenterVertically, modifier = full) {
                    RadioButton(gender == "male", { gender = "male" }); Text("مرد")
                    Spacer(Modifier.width(8.dp))
                    RadioButton(gender == "female", { gender = "female" }); Text("زن")
                }
                Row(verticalAlignment = Alignment.CenterVertically, modifier = full) {
                    RadioButton(gender == "unspecified", { gender = "unspecified" }); Text("ترجیح می‌دهم نگویم")
                }
                Row(verticalAlignment = Alignment.CenterVertically, modifier = full) {
                    Checkbox(terms, { terms = it }); Text("قوانین را می‌پذیرم")
                }
                Text("ثبت‌نام فقط برای افراد ۱۸ سال به بالا امکان‌پذیر است.", style = MaterialTheme.typography.bodySmall)
            }
        }

        error?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(vertical = 8.dp)) }
        Spacer(Modifier.height(12.dp))

        val profileValid = first.isNotBlank() && last.isNotBlank() && username.trim().length in 3..20 &&
            birthIso != null && gender != null && Validators.isStrongPassword(pass) && terms
        val enabled = !busy && when (step) {
            Step.PHONE -> phoneInput.isNotBlank()
            Step.CODE -> code.length == 6
            Step.PROFILE -> profileValid
        }

        Button(
            enabled = enabled,
            onClick = {
                when (step) {
                    Step.PHONE -> {
                        val ph = Validators.normalizePhone(phoneInput)
                        if (ph == null) {
                            error = "شماره موبایل معتبر نیست (مثلاً 09123456789)."
                        } else {
                            busy = true
                            error = null
                            scope.launch {
                                val ok = attempt({ error = it }) { repo.requestOtp(ph) }
                                busy = false
                                if (ok != null) {
                                    phone = ph
                                    code = ""
                                    step = Step.CODE
                                }
                            }
                        }
                    }
                    Step.CODE -> {
                        busy = true
                        error = null
                        scope.launch {
                            val token = attempt({ error = it }) { repo.verifyOtp(phone, code) }
                            busy = false
                            if (token != null) {
                                onboardingToken = token
                                step = Step.PROFILE
                            }
                        }
                    }
                    Step.PROFILE -> {
                        val bd = Validators.normalizeBirthDate(birthIso ?: "")
                        val g = gender
                        if (bd == null || g == null) {
                            error = "تاریخ تولد معتبر نیست؛ دوباره انتخاب کنید."
                        } else if (!Validators.isAtLeastAge(bd, 18)) {
                            error = "ثبت‌نام فقط برای افراد ۱۸ سال به بالا امکان‌پذیر است."
                        } else {
                            busy = true
                            error = null
                            val profile = OnboardingProfile(
                                firstName = first.trim(),
                                lastName = last.trim(),
                                username = username.trim(),
                                birthDateIso = bd,
                                gender = g,
                                password = pass,
                                instagramId = insta.trim().ifBlank { null },
                            )
                            scope.launch {
                                val s = attempt({ error = it }) { repo.completeOnboarding(onboardingToken, profile) }
                                busy = false
                                if (s != null) onLoggedIn(s.accessToken, s.refreshToken, s.displayName)
                            }
                        }
                    }
                }
            },
            modifier = full.height(48.dp),
        ) {
            Text(
                if (busy) "…" else when (step) {
                    Step.PHONE -> "دریافت کد تأیید"
                    Step.CODE -> "تأیید کد"
                    Step.PROFILE -> "ساخت حساب"
                }
            )
        }
        TextButton(onClick = onBack, enabled = !busy) { Text("بازگشت به ورود") }
    }
}

/** فهرست قوانین رمز عبور که با تایپ کاربر زنده به‌روز می‌شود. */
@Composable
private fun PasswordRules(pass: String) {
    val c = Validators.checkPassword(pass)
    val rules = listOf(
        c.longEnough to "حداقل ۸ نویسه",
        c.hasLower to "یک حرف کوچک انگلیسی (a-z)",
        c.hasUpper to "یک حرف بزرگ انگلیسی (A-Z)",
        c.hasDigit to "یک عدد انگلیسی (0-9)",
        c.hasSymbol to "یک علامت مانند ! @ # \$ % &",
    )
    Column(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
        rules.forEach { (ok, text) ->
            Text(
                (if (ok) "✓ " else "✗ ") + text,
                style = MaterialTheme.typography.bodySmall,
                color = if (ok) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}
