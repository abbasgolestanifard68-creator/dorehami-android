package ir.dorehami.app

import android.content.pm.ApplicationInfo
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import ir.dorehami.app.auth.ApiAuthRepository
import ir.dorehami.app.auth.AuthRepository
import ir.dorehami.app.auth.FakeAuthRepository
import ir.dorehami.app.chat.ApiChatRepository
import ir.dorehami.app.chat.ChatRepository
import ir.dorehami.app.chat.FakeChatRepository
import ir.dorehami.app.data.SessionStore
import ir.dorehami.app.ui.DorehamiTheme
import ir.dorehami.app.ui.HomeScreen
import ir.dorehami.app.ui.LoginScreen
import ir.dorehami.app.ui.RegisterScreen

/** فاز ۲ (در جریان): ورود با تأیید شماره (OTP) + رمز، نشست، و رابط چت روی داده نمونه. نقشه در فازهای بعد. */
class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val store = SessionStore(applicationContext)
        val demoRepo = FakeChatRepository() // برای «ورود آزمایشی» همیشه داده نمونه
        val chatRepo: ChatRepository = if (Config.USE_FAKE_CHAT) demoRepo else ApiChatRepository(store)
        val isDebug = (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
        // احراز هویتِ آزمایشی فقط در نسخهٔ debug فعال می‌شود؛ در release همیشه سرور واقعی
        val authRepo: AuthRepository =
            if (Config.USE_FAKE_AUTH && isDebug) FakeAuthRepository() else ApiAuthRepository(applicationContext)
        setContent {
            DorehamiTheme {
                CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
                    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                        // اندروید ۱۵ به‌صورت پیش‌فرض لبه‌به‌لبه است؛ محتوا را از زیر نوار وضعیت و کیبورد بیرون نگه می‌داریم
                        Box(Modifier.fillMaxSize().safeDrawingPadding()) {
                            var screen by remember { mutableStateOf(if (store.loggedIn) "home" else "login") }
                            var demo by remember { mutableStateOf(false) }
                            val expired by store.sessionExpired.collectAsState()
                            // وقتی سرور تمدید توکن را رد کرد، نشست پاک شده و به صفحهٔ ورود برمی‌گردیم
                            LaunchedEffect(expired) {
                                if (expired) {
                                    demo = false
                                    screen = "login"
                                    store.sessionExpired.value = false
                                }
                            }
                            val done: (String, String, String) -> Unit = { a, r, n -> store.save(a, r, n); screen = "home" }
                            when (screen) {
                                "login" -> LoginScreen(authRepo, done, { screen = "register" }, if (isDebug) ({ demo = true; screen = "home" }) else null)
                                "register" -> RegisterScreen(authRepo, done) { screen = "login" }
                                else -> HomeScreen(if (demo) "کاربر آزمایشی" else (store.displayName ?: ""), if (demo) demoRepo else chatRepo) { store.clear(); demo = false; screen = "login" }
                            }
                        }
                    }
                }
            }
        }
    }
}
