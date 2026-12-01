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
import ir.dorehami.app.net.Api
import ir.dorehami.app.net.ApiResult
import ir.dorehami.app.util.Validators
import kotlinx.coroutines.launch
import org.json.JSONObject

private fun errorText(f: ApiResult.Fail): String = when (f.code) {
    "VALIDATION_ERROR" -> "اطلاعات واردشده را بررسی کنید."
    "INVALID_CREDENTIALS", "UNAUTHORIZED" -> "شماره موبایل یا رمز عبور صحیح نیست."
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
    val scope = rememberCoroutineScope()

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        Text("دورهمی", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.headlineLarge)
        Spacer(Modifier.height(24.dp))
        OutlinedTextField(id, { id = it }, label = { Text("شماره موبایل") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(pass, { pass = it }, label = { Text("رمز عبور") }, singleLine = true, visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password), modifier = Modifier.fillMaxWidth())
        error?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(top = 8.dp)) }
        Spacer(Modifier.height(16.dp))
        Button(
            enabled = !busy && id.isNotBlank() && pass.isNotEmpty(),
            onClick = {
                busy = true; error = null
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
                        handleAuth(Api.post("/auth/password/login", body), onLoggedIn) { error = it }
                    }
                    busy = false
                }
            },
            modifier = Modifier.fillMaxWidth().height(48.dp),
        ) { Text(if (busy) "…" else "ورود") }
        TextButton(onClick = onRegister) { Text("ثبت‌نام") }
    }
}

@Composable
fun RegisterScreen(onBack: () -> Unit) {
    Column(
        Modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text("ثبت‌نام دورهمی", style = MaterialTheme.typography.headlineMedium, color = MaterialTheme.colorScheme.primary)
        Spacer(Modifier.height(20.dp))
        Text(
            "ثبت‌نام تا زمان فعال‌شدن روش امن تأیید مالکیت شماره تلفن موقتاً غیرفعال است. هیچ حسابی بدون تأیید شماره موبایل ساخته نمی‌شود.",
            style = MaterialTheme.typography.bodyLarge,
        )
        Spacer(Modifier.height(20.dp))
        Button(onClick = onBack, modifier = Modifier.fillMaxWidth()) { Text("بازگشت به ورود") }
    }
}
