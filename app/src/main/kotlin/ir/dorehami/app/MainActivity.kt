package ir.dorehami.app

import android.content.Intent
import android.content.pm.ApplicationInfo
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
import ir.dorehami.app.chat.UnavailableChatRepository
import ir.dorehami.app.chat.selectChatRepository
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
    private val referralCodeIntent = mutableStateOf<String?>(null)

    private fun readReferralCode(intent: Intent?): String? {
        val uri = intent?.data ?: return null
        if (uri.scheme != "dorehami" || uri.host != "ref") return null
        return (uri.lastPathSegment ?: uri.getQueryParameter("code"))
            ?.takeIf { it.matches(Regex("^[A-Za-z0-9_-]{6,32}$")) }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        referralCodeIntent.value = readReferralCode(intent)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        val store = SessionStore(applicationContext)
        val isDebug = (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
        val demoRepo = FakeChatRepository()
        val chatRepo: ChatRepository = selectChatRepository(
            isDebugBuild = isDebug,
            useFakeChat = Config.USE_FAKE_CHAT,
            useChatApi = Config.USE_CHAT_API,
            fakeRepository = demoRepo,
            apiRepository = ApiChatRepository(store),
            unavailableRepository = UnavailableChatRepository(),
        )
        referralCodeIntent.value = readReferralCode(intent)
        setContent {
            DorehamiTheme {
                CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
                    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                        Box(Modifier.fillMaxSize().safeDrawingPadding()) {
                            val incomingReferralCode by referralCodeIntent
                            var screen by remember { mutableStateOf(if (store.loggedIn) "home" else "login") }
                            var demo by remember { mutableStateOf(false) }
                            var biometricCredentialEnabled by remember { mutableStateOf(DeviceKeyManager(store.accountUsername.orEmpty()).hasKey()) }
                            val expired by store.sessionExpired.collectAsState()
                            LaunchedEffect(expired) {
                                if (expired) {
                                    demo = false
                                    screen = "login"
                                    store.sessionExpired.value = false
                                }
                            }
                            val done: (String, String, String, String) -> Unit = { access, refresh, name, username ->
                                demo = false
                                store.save(access, refresh, name, username)
                                biometricCredentialEnabled = DeviceKeyManager(username).hasKey()
                                screen = "home"
                            }
                            when (screen) {
                                "login" -> LoginScreen(
                                    onLoggedIn = done,
                                    installationId = store.installationId,
                                    onRegister = { screen = "register" },
                                    onDemo = if (isDebug) ({ demo = true; screen = "home" }) else null,
                                )
                                "register" -> RegisterScreen(store.installationId, incomingReferralCode) {
                                    screen = "login"
                                    referralCodeIntent.value = null
                                }
                                else -> {
                                    val scope = rememberCoroutineScope()
                                    HomeScreen(
                                        name = if (demo) "کاربر آزمایشی" else (store.displayName ?: ""),
                                        repo = if (demo) demoRepo else chatRepo,
                                        store = store,
                                        hasBiometricCredential = !demo && biometricCredentialEnabled,
                                        onRemoveBiometric = {
                                            scope.launch {
                                                when (val result = Api.postAuthed(
                                                    "/auth/device-credentials/revoke",
                                                    JSONObject().put("installationId", store.installationId),
                                                    store,
                                                )) {
                                                    is ApiResult.Ok -> {
                                                        DeviceKeyManager(store.accountUsername.orEmpty()).deleteKey()
                                                        biometricCredentialEnabled = false
                                                        Toast.makeText(this@MainActivity, "ورود زیست‌سنجی این دستگاه حذف شد.", Toast.LENGTH_LONG).show()
                                                    }
                                                    is ApiResult.Fail -> Toast.makeText(this@MainActivity, result.message, Toast.LENGTH_LONG).show()
                                                }
                                            }
                                        },
                                        onLogout = {
                                            if (demo) {
                                                demo = false
                                                screen = "login"
                                            } else {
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
