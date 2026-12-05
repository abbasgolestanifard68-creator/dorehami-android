package ir.dorehami.app

import android.os.Bundle
import android.view.WindowManager
import android.widget.Toast
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.fragment.app.FragmentActivity
import ir.dorehami.app.chat.ApiChatRepository
import ir.dorehami.app.chat.ChatRepository
import ir.dorehami.app.chat.FakeChatRepository
import ir.dorehami.app.data.DeviceKeyManager
import ir.dorehami.app.data.SessionStore
import ir.dorehami.app.net.Api
import ir.dorehami.app.net.ApiResult
import ir.dorehami.app.ui.DorehamiTheme
import ir.dorehami.app.ui.HomeScreen
import ir.dorehami.app.ui.LoginScreen
import ir.dorehami.app.ui.RegisterScreen
import kotlinx.coroutines.launch
import org.json.JSONObject

class MainActivity : FragmentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        val store = SessionStore(applicationContext)
        val demoRepo = FakeChatRepository()
        val chatRepo: ChatRepository = if (Config.USE_FAKE_CHAT) demoRepo else ApiChatRepository(store)
        setContent {
            DorehamiTheme {
                CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
                    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                        Box(Modifier.fillMaxSize().safeDrawingPadding()) {
                            var screen by remember { mutableStateOf(if (store.loggedIn) "home" else "login") }
                            var biometricCredentialEnabled by remember { mutableStateOf(DeviceKeyManager().hasKey()) }
                            val expired by store.sessionExpired.collectAsState()
                            LaunchedEffect(expired) {
                                if (expired) {
                                    screen = "login"
                                    store.sessionExpired.value = false
                                }
                            }
                            val done: (String, String, String) -> Unit = { access, refresh, name ->
                                store.save(access, refresh, name)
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
                                                        Toast.makeText(this@MainActivity, "ورود زیست‌سنجی این دستگاه حذف شد.", Toast.LENGTH_LONG).show()
                                                    }
                                                    is ApiResult.Fail -> Toast.makeText(this@MainActivity, result.message, Toast.LENGTH_LONG).show()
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
