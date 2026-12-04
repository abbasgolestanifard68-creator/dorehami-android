package ir.dorehami.app

import android.os.Bundle
import android.view.WindowManager
import androidx.fragment.app.FragmentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import ir.dorehami.app.chat.FakeChatRepository
import ir.dorehami.app.chat.ApiChatRepository
import ir.dorehami.app.chat.ChatRepository
import ir.dorehami.app.data.SessionStore
import ir.dorehami.app.data.DeviceKeyManager
import ir.dorehami.app.net.Api
import ir.dorehami.app.net.ApiResult
import android.widget.Toast
import org.json.JSONObject
import kotlinx.coroutines.launch
import ir.dorehami.app.ui.DorehamiTheme
import ir.dorehami.app.ui.HomeScreen
import ir.dorehami.app.ui.LoginScreen
import ir.dorehami.app.ui.RegisterScreen

/** فاز ۲ (در جریان): ورود/ثبت‌نام، نشست، و رابط چت روی داده نمونه. نقشه در فازهای بعد. */
class MainActivity : FragmentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Prevent Android screenshots, screen recordings, and recent-app previews from exposing app content.
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        val store = SessionStore(applicationContext)
        val chatRepo: ChatRepository = if (Config.USE_FAKE_CHAT) FakeChatRepository() else ApiChatRepository(store)
        setContent {
            DorehamiTheme {
                CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
                    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                        // اندروید ۱۵ به‌صورت پیش‌فرض لبه‌به‌لبه است؛ محتوا را از زیر نوار وضعیت و کیبورد بیرون نگه می‌داریم
                        Box(Modifier.fillMaxSize().safeDrawingPadding()) {
                            var screen by remember { mutableStateOf(if (store.loggedIn) "home" else "login") }
                            var biometricCredentialEnabled by remember { mutableStateOf(DeviceKeyManager().hasKey()) }
                            val done: (String, String, String) -> Unit = { a, r, n ->
                                store.save(a, r, n)
                                biometricCredentialEnabled = DeviceKeyManager().hasKey()
                                screen = "home"
                            }
                            when (screen) {
                                "login" -> LoginScreen(done, store.installationId) { screen = "register" }
                                "register" -> RegisterScreen(store.installationId) { screen = "login" }
                                else -> {
                                    val scope = rememberCoroutineScope()
                                    HomeScreen(
                                        name = store.displayName ?: "",
                                        repo = chatRepo,
                                        store = store,
                                        hasBiometricCredential = biometricCredentialEnabled,
                                        onRemoveBiometric = {
                                            scope.launch {
                                                when (val result = Api.postAuthed(
                                                    "/auth/device-credentials/revoke",
                                                    JSONObject().put("installationId", store.installationId),
                                                    store,
                                                )) {
                                                    is ApiResult.Ok -> {
                                                        DeviceKeyManager().deleteKey()
                                                        biometricCredentialEnabled = false
                                                        Toast.makeText(this@MainActivity, "ورود با اثر انگشت این دستگاه حذف شد.", Toast.LENGTH_LONG).show()
                                                    }
                                                    is ApiResult.Fail -> {
                                                        Toast.makeText(this@MainActivity, result.message, Toast.LENGTH_LONG).show()
                                                    }
                                                }
                                            }
                                        },
                                        onLogout = {
                                            scope.launch {
                                                when (val result = Api.postAuthed("/auth/session/logout", JSONObject(), store)) {
                                                    is ApiResult.Ok -> {
                                                        store.clear()
                                                        screen = "login"
                                                    }
                                                    is ApiResult.Fail -> {
                                                        if (result.status == 401) {
                                                            store.clear()
                                                            screen = "login"
                                                        } else {
                                                            Toast.makeText(this@MainActivity, result.message, Toast.LENGTH_LONG).show()
                                                        }
                                                    }
                                                }
                                            }
                                        },
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
