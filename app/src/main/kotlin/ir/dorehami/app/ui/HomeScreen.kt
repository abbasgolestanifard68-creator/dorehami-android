package ir.dorehami.app.ui

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import ir.dorehami.app.Config
import ir.dorehami.app.chat.ChatRepository
import ir.dorehami.app.chat.Conversation
import ir.dorehami.app.data.SessionStore

/** صفحهٔ اصلی: گفتگوها، دوستان و پروفایل؛ سایر قابلیت‌ها به‌صورت افزایشی اضافه می‌شوند. */
@Composable
fun HomeScreen(name: String, repo: ChatRepository, store: SessionStore, hasBiometricCredential: Boolean = false, onRemoveBiometric: () -> Unit = {}, onLogout: () -> Unit) {
    var tab by remember { mutableStateOf(0) }
    var open by remember { mutableStateOf<Conversation?>(null) }
    var refresh by remember { mutableStateOf(0) }

    val current = open
    if (current != null) {
        ChatScreen(repo, current) { open = null; refresh++ }
        return
    }

    Scaffold(
        bottomBar = {
            NavigationBar {
                NavigationBarItem(selected = tab == 0, onClick = { tab = 0 }, icon = { Text("💬") }, label = { Text("گفتگوها") })
                NavigationBarItem(selected = tab == 1, onClick = { tab = 1 }, icon = { Text("👥") }, label = { Text("دوستان") })
                NavigationBarItem(selected = tab == 2, onClick = { tab = 2 }, icon = { Text("👤") }, label = { Text("پروفایل") })
            }
        }
    ) { inner ->
        Box(Modifier.fillMaxSize().padding(inner)) {
            when (tab) {
                0 -> ChatListScreen(repo, refresh) { open = it }
                1 -> if (Config.USE_FRIENDS_API) FriendsScreen(store) else {
                    Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
                        Text("بخش دوستان", style = MaterialTheme.typography.titleLarge)
                        Spacer(Modifier.height(8.dp))
                        Text("رابط آماده است؛ اتصال شبکه پس از راه‌اندازی API آزمایشی فعال می‌شود.", style = MaterialTheme.typography.bodyMedium)
                    }
                }
                else -> Column(
                    Modifier.fillMaxSize().padding(24.dp),
                    verticalArrangement = Arrangement.Center,
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Text(if (name.isBlank()) "کاربر دورهمی" else name, style = MaterialTheme.typography.titleLarge)
                    if (hasBiometricCredential) {
                        Spacer(Modifier.height(12.dp))
                        OutlinedButton(onClick = onRemoveBiometric) { Text("حذف ورود زیست‌سنجی این دستگاه") }
                    }
                    Spacer(Modifier.height(16.dp))
                    OutlinedButton(onClick = onLogout) { Text("خروج") }
                }
            }
        }
    }
}
