package ir.dorehami.app.ui

import android.content.Context
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import java.util.UUID
import ir.dorehami.app.net.Api
import ir.dorehami.app.net.ApiResult
import ir.dorehami.app.util.Validators
import kotlinx.coroutines.launch
import org.json.JSONObject

private fun apiError(result: ApiResult.Fail): String = when (result.code.uppercase()) {
    "VALIDATION_ERROR" -> "اطلاعات واردشده را بررسی کنید."
    "OTP_INVALID" -> "کد واردشده صحیح نیست."
    "OTP_EXPIRED" -> "مهلت کد تمام شده است؛ کد تازه بگیرید."
    "OTP_RATE_LIMITED" -> "تعداد درخواست‌ها زیاد است؛ کمی بعد دوباره تلاش کنید."
    "AGE_RESTRICTED" -> "ثبت‌نام فقط برای افراد ۱۸ سال به بالا امکان‌پذیر است."
    "SESSION_ALREADY_ACTIVE" -> "برای ورود، ابتدا باید نشست فعال قبلی پایان یابد."
    else -> result.message.ifBlank { "خطایی رخ داد. دوباره تلاش کنید." }
}

private fun phoneE164(raw: String): String? {
    val local = Validators.normalizePhone(raw) ?: return null
    return "+98" + local.drop(1)
}

private fun displayName(json: JSONObject): String {
    val user = json.optJSONObject("user") ?: return ""
    return listOf(user.optString("firstName"), user.optString("lastName"))
        .filter { it.isNotBlank() && it != "null" }
        .joinToString(" ")
}

private fun tokens(json: JSONObject): Pair<String, String>? {
    val value = json.optJSONObject("tokens") ?: return null
    val access = value.optString("accessToken")
    val refresh = value.optString("refreshToken")
    return if (access.isNotBlank() && refresh.isNotBlank()) access to refresh else null
}

private suspend fun requestOtp(phone: String, intent: String): String {
    val response = Api.post(
        "/auth/otp/request",
        JSONObject()
            .put("phone", phone)
            .put("intent", intent)
            .put("app", JSONObject().put("version", "0.1.0").put("platform", "android"))
    )
    return when (response) {
        is ApiResult.Fail -> throw IllegalStateException(apiError(response))
        is ApiResult.Ok -> response.json.optString("challengeId")
            .takeIf { it.isNotBlank() }
            ?: throw IllegalStateException("پاسخ سرور شناسه درخواست کد را ندارد.")
    }
}

private fun installationId(context: Context): String {
    val preferences = context.getSharedPreferences("device_identity", Context.MODE_PRIVATE)
    val existing = preferences.getString("installation_id", null)
    if (!existing.isNullOrBlank()) return existing
    val generated = UUID.randomUUID().toString()
    preferences.edit().putString("installation_id", generated).apply()
    return generated
}

private suspend fun verifyOtp(challengeId: String, code: String, installId: String): JSONObject {
    val response = Api.post(
        "/auth/otp/verify",
        JSONObject()
            .put("challengeId", challengeId)
            .put("code", code)
            .put("device", JSONObject()
                .put("installationId", installId)
                .put("platform", "android")
                .put("appVersion", "0.1.0"))
    )
    return when (response) {
        is ApiResult.Fail -> throw IllegalStateException(apiError(response))
        is ApiResult.Ok -> response.json
    }
}

@Composable
fun LoginScreen(onLoggedIn: (String, String, String) -> Unit, onRegister: () -> Unit) {
    var phone by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var challengeId by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val context = androidx.compose.ui.platform.LocalContext.current
    val installId = remember(context) { installationId(context) }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text("دورهمی", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.headlineLarge)
        Spacer(Modifier.height(24.dp))
        if (challengeId == null) {
            OutlinedTextField(
                value = phone,
                onValueChange = { phone = it },
                label = { Text("شماره موبایل") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                modifier = Modifier.fillMaxWidth()
            )
            Text("برای ورود، کد یک‌بارمصرف برای شماره شما ارسال می‌شود.", style = MaterialTheme.typography.bodySmall)
        } else {
            Text("کد تأیید ارسال‌شده به $phone را وارد کنید.")
            Spacer(Modifier.height(12.dp))
            OutlinedTextField(
                value = code,
                onValueChange = { value -> code = Validators.normalizeDigits(value).filter(Char::isDigit).take(6) },
                label = { Text("کد یک‌بارمصرف") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                modifier = Modifier.fillMaxWidth()
            )
            TextButton(onClick = { challengeId = null; code = ""; error = null }, enabled = !busy) {
                Text("اصلاح شماره موبایل")
            }
        }
        error?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(top = 8.dp)) }
        Spacer(Modifier.height(16.dp))
        Button(
            enabled = !busy && if (challengeId == null) phoneE164(phone) != null else code.length == 6,
            onClick = {
                busy = true
                error = null
                scope.launch {
                    try {
                        if (challengeId == null) {
                            challengeId = requestOtp(phoneE164(phone)!!, "sign_in")
                        } else {
                            val response = verifyOtp(challengeId!!, code, installId)
                            val pair = tokens(response)
                            if (pair == null) {
                                error = "ورود کامل نشد؛ پاسخ نشست از سرور دریافت نشد."
                            } else {
                                onLoggedIn(pair.first, pair.second, displayName(response))
                            }
                        }
                    } catch (e: Exception) {
                        error = e.message ?: "خطای نامشخص"
                    } finally {
                        busy = false
                    }
                }
            },
            modifier = Modifier.fillMaxWidth().height(48.dp)
        ) {
            Text(if (busy) "لطفاً صبر کنید…" else if (challengeId == null) "دریافت کد ورود" else "تأیید و ورود")
        }
        TextButton(onClick = onRegister, enabled = !busy) { Text("ساخت حساب جدید") }
    }
}

@Composable
fun RegisterScreen(onLoggedIn: (String, String, String) -> Unit, onBack: () -> Unit) {
    var first by remember { mutableStateOf("") }
    var last by remember { mutableStateOf("") }
    var username by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var birth by remember { mutableStateOf("") }
    var insta by remember { mutableStateOf("") }
    var gender by remember { mutableStateOf("unspecified") }
    var terms by remember { mutableStateOf(false) }
    var code by remember { mutableStateOf("") }
    var challengeId by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val context = androidx.compose.ui.platform.LocalContext.current
    val installId = remember(context) { installationId(context) }
    val full = Modifier.fillMaxWidth()

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text("ساخت حساب دورهمی", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.headlineMedium)
        Spacer(Modifier.height(16.dp))
        if (challengeId == null) {
            OutlinedTextField(first, { first = it }, label = { Text("نام") }, singleLine = true, modifier = full)
            OutlinedTextField(last, { last = it }, label = { Text("نام خانوادگی") }, singleLine = true, modifier = full)
            OutlinedTextField(username, { username = it }, label = { Text("نام کاربری انگلیسی") }, singleLine = true, modifier = full)
            OutlinedTextField(
                phone, { phone = it }, label = { Text("شماره موبایل") }, singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone), modifier = full
            )
            OutlinedTextField(
                birth, { birth = it }, label = { Text("تاریخ تولد میلادی (YYYY-MM-DD)") }, singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = full
            )
            OutlinedTextField(insta, { insta = it }, label = { Text("آیدی اینستاگرام (اختیاری)") }, singleLine = true, modifier = full)
            Row(verticalAlignment = Alignment.CenterVertically, modifier = full) {
                RadioButton(gender == "male", { gender = "male" }); Text("مرد")
                Spacer(Modifier.width(12.dp))
                RadioButton(gender == "female", { gender = "female" }); Text("زن")
                Spacer(Modifier.width(12.dp))
                RadioButton(gender == "unspecified", { gender = "unspecified" }); Text("ترجیح می‌دهم نگویم")
            }
            Row(verticalAlignment = Alignment.CenterVertically, modifier = full) {
                Checkbox(terms, { terms = it }); Text("قوانین را می‌پذیرم")
            }
            Text("پس از تأیید شماره، حساب ساخته می‌شود. سن ۱۸ سال باید توسط سرور تأیید شود.", style = MaterialTheme.typography.bodySmall)
        } else {
            Text("کد تأیید ارسال‌شده به $phone را وارد کنید.")
            OutlinedTextField(
                value = code,
                onValueChange = { value -> code = Validators.normalizeDigits(value).filter(Char::isDigit).take(6) },
                label = { Text("کد یک‌بارمصرف") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                modifier = full
            )
            TextButton(onClick = { challengeId = null; code = ""; error = null }, enabled = !busy) {
                Text("بازگشت به اطلاعات ثبت‌نام")
            }
        }
        error?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(vertical = 8.dp)) }
        Spacer(Modifier.height(12.dp))
        val formValid = first.isNotBlank() && last.isNotBlank() && username.isNotBlank() &&
            phoneE164(phone) != null && Validators.normalizeBirthDate(birth) != null && terms
        Button(
            enabled = !busy && if (challengeId == null) formValid else code.length == 6,
            onClick = {
                busy = true
                error = null
                scope.launch {
                    try {
                        if (challengeId == null) {
                            challengeId = requestOtp(phoneE164(phone)!!, "sign_up")
                        } else {
                            val verified = verifyOtp(challengeId!!, code, installId)
                            val pair = tokens(verified)
                            if (pair == null) {
                                error = "تأیید شماره انجام شد، اما توکن موقت تکمیل پروفایل از سرور دریافت نشد."
                            } else {
                                val profile = JSONObject()
                                    .put("firstName", first.trim())
                                    .put("lastName", last.trim())
                                    .put("username", username.trim())
                                    .put("birthDate", Validators.normalizeBirthDate(birth))
                                    .put("gender", gender)
                                    .put("acceptTerms", true)
                                if (insta.isNotBlank()) profile.put("instagramId", insta.trim())
                                when (val completed = Api.post("/auth/profile/complete", profile, pair.first)) {
                                    is ApiResult.Fail -> error = apiError(completed)
                                    is ApiResult.Ok -> {
                                        val finalTokens = tokens(completed.json) ?: pair
                                        val name = displayName(completed.json).ifBlank { "$first $last".trim() }
                                        onLoggedIn(finalTokens.first, finalTokens.second, name)
                                    }
                                }
                            }
                        }
                    } catch (e: Exception) {
                        error = e.message ?: "خطای نامشخص"
                    } finally {
                        busy = false
                    }
                }
            },
            modifier = full.height(48.dp)
        ) {
            Text(if (busy) "لطفاً صبر کنید…" else if (challengeId == null) "تأیید شماره و ادامه" else "تأیید کد و ساخت حساب")
        }
        TextButton(onClick = onBack, enabled = !busy) { Text("بازگشت به ورود") }
    }
}
