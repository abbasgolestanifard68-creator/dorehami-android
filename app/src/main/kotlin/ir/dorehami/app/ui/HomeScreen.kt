package ir.dorehami.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import ir.dorehami.app.chat.ChatRepository
import ir.dorehami.app.chat.Conversation
import ir.dorehami.app.data.SessionStore

@Composable
fun HomeScreen(
    name: String,
    repo: ChatRepository,
    store: SessionStore,
    hasBiometricCredential: Boolean,
    onRemoveBiometric: () -> Unit,
    onLogout: () -> Unit,
) {
    var tab by remember { mutableStateOf(0) }
    var open by remember { mutableStateOf<Conversation?>(null) }
    var refresh by remember { mutableStateOf(0) }
    var confirmBiometricRemoval by remember { mutableStateOf(false) }

    val current = open
    if (current != null) {
        ChatScreen(repo, current) { open = null; refresh++ }
        return
    }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        bottomBar = {
            NavigationBar(
                containerColor = MaterialTheme.colorScheme.surface,
                contentColor = MaterialTheme.colorScheme.onSurface,
                tonalElevation = 8.dp,
            ) {
                NavigationBarItem(
                    selected = tab == 0,
                    onClick = { tab = 0 },
                    icon = { Text("💬") },
                    label = { Text("گفتگوها") },
                    colors = NavigationBarItemDefaults.colors(
                        selectedIconColor = MaterialTheme.colorScheme.primary,
                        selectedTextColor = MaterialTheme.colorScheme.primary,
                        indicatorColor = MaterialTheme.colorScheme.primaryContainer,
                    ),
                )
                NavigationBarItem(
                    selected = tab == 1,
                    onClick = { tab = 1 },
                    icon = { Text("👤") },
                    label = { Text("پروفایل") },
                    colors = NavigationBarItemDefaults.colors(
                        selectedIconColor = MaterialTheme.colorScheme.primary,
                        selectedTextColor = MaterialTheme.colorScheme.primary,
                        indicatorColor = MaterialTheme.colorScheme.primaryContainer,
                    ),
                )
                NavigationBarItem(
                    selected = tab == 2,
                    onClick = { tab = 2 },
                    icon = { Text("🛟") },
                    label = { Text("پشتیبانی") },
                    colors = NavigationBarItemDefaults.colors(
                        selectedIconColor = MaterialTheme.colorScheme.primary,
                        selectedTextColor = MaterialTheme.colorScheme.primary,
                        indicatorColor = MaterialTheme.colorScheme.primaryContainer,
                    ),
                )
            }
        },
    ) { inner ->
        Box(Modifier.fillMaxSize().padding(inner)) {
            if (tab == 0) {
                Column(Modifier.fillMaxSize()) {
                    Column(
                        Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 18.dp, bottom = 16.dp),
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(
                                    "دورهمی",
                                    style = MaterialTheme.typography.headlineMedium,
                                    fontWeight = FontWeight.ExtraBold,
                                    color = MaterialTheme.colorScheme.primary,
                                )
                                Text(
                                    "آدم‌ها، نزدیک‌تر از همیشه",
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            Surface(
                                shape = CircleShape,
                                color = MaterialTheme.colorScheme.primaryContainer,
                                modifier = Modifier.size(46.dp),
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Text("✦", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.titleLarge)
                                }
                            }
                        }
                        Spacer(Modifier.height(18.dp))
                        Surface(
                            shape = RoundedCornerShape(22.dp),
                            color = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Column(Modifier.padding(horizontal = 18.dp, vertical = 17.dp)) {
                                Text(
                                    if (name.isBlank()) "خوش آمدی به دورهمی" else "خوش اومدی، $name",
                                    color = MaterialTheme.colorScheme.onPrimary,
                                    style = MaterialTheme.typography.titleLarge,
                                    fontWeight = FontWeight.Bold,
                                )
                                Spacer(Modifier.height(4.dp))
                                Text(
                                    "گفتگوهای خودت را از اینجا دنبال کن",
                                    color = MaterialTheme.colorScheme.onPrimary.copy(alpha = 0.86f),
                                    style = MaterialTheme.typography.bodyMedium,
                                )
                            }
                        }
                        Spacer(Modifier.height(20.dp))
                        Text(
                            "گفتگوهای اخیر",
                            style = MaterialTheme.typography.titleLarge,
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.onBackground,
                        )
                        Spacer(Modifier.height(3.dp))
                        Text(
                            "پیام‌ها و ارتباط‌های شما، یک‌جا و مرتب",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    ChatListScreen(repo, refresh) { open = it }
                }
            } else if (tab == 1) {
                ProfileContent(
                    name = name,
                    hasBiometricCredential = hasBiometricCredential,
                    onRemoveBiometric = { confirmBiometricRemoval = true },
                    onLogout = onLogout,
                )
            } else {
                SupportSafetyScreen(store)
            }
        }
    }

    if (confirmBiometricRemoval) {
        AlertDialog(
            onDismissRequest = { confirmBiometricRemoval = false },
            title = { Text("حذف ورود بیومتریک") },
            text = { Text("کلید ورود با اثر انگشت این دستگاه از حساب شما حذف می‌شود. برای ورود بعدی می‌توانید از رمز عبور استفاده کنید.") },
            confirmButton = {
                TextButton(onClick = {
                    confirmBiometricRemoval = false
                    onRemoveBiometric()
                }) { Text("حذف") }
            },
            dismissButton = {
                TextButton(onClick = { confirmBiometricRemoval = false }) { Text("انصراف") }
            },
        )
    }
}

@Composable
private fun ProfileContent(
    name: String,
    hasBiometricCredential: Boolean,
    onRemoveBiometric: () -> Unit,
    onLogout: () -> Unit,
) {
    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 22.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            "پروفایل من",
            modifier = Modifier.fillMaxWidth(),
            style = MaterialTheme.typography.headlineSmall,
            fontWeight = FontWeight.ExtraBold,
            color = MaterialTheme.colorScheme.onBackground,
        )
        Spacer(Modifier.height(22.dp))
        Surface(
            shape = CircleShape,
            color = MaterialTheme.colorScheme.primaryContainer,
            modifier = Modifier.size(88.dp),
        ) {
            Box(contentAlignment = Alignment.Center) {
                Text("👤", style = MaterialTheme.typography.headlineLarge)
            }
        }
        Spacer(Modifier.height(14.dp))
        Text(
            if (name.isBlank()) "کاربر دورهمی" else name,
            style = MaterialTheme.typography.titleLarge,
            fontWeight = FontWeight.Bold,
        )
        Text(
            "مدیریت اطلاعات و امنیت حساب",
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            style = MaterialTheme.typography.bodyMedium,
        )
        Spacer(Modifier.height(26.dp))

        ProfileSectionCard(title = "امنیت حساب") {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("ورود با اثر انگشت", style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold)
                    Spacer(Modifier.height(3.dp))
                    Text(
                        "کلید امن این دستگاه",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Surface(
                    shape = RoundedCornerShape(50),
                    color = if (hasBiometricCredential) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceVariant,
                ) {
                    Text(
                        if (hasBiometricCredential) "فعال" else "غیرفعال",
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                        color = if (hasBiometricCredential) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                        style = MaterialTheme.typography.labelLarge,
                    )
                }
            }
            if (hasBiometricCredential) {
                Spacer(Modifier.height(14.dp))
                HorizontalDivider(color = MaterialTheme.colorScheme.outline.copy(alpha = 0.55f))
                Spacer(Modifier.height(12.dp))
                OutlinedButton(
                    onClick = onRemoveBiometric,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                ) {
                    Text("حذف ورود با اثر انگشت این دستگاه")
                }
            }
        }

        Spacer(Modifier.height(14.dp))
        ProfileSectionCard(title = "حریم خصوصی و اطلاعات") {
            Text(
                "تنظیمات نمایش وضعیت آنلاین، اطلاعات پروفایل و ارتباط‌ها در مرحله بعدی به این بخش اضافه می‌شوند. تا زمان اتصال تنظیمات به سرور، گزینه نمایشی یا ذخیره‌نشونده‌ای فعال نشده است.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }

        Spacer(Modifier.height(24.dp))
        OutlinedButton(
            onClick = onLogout,
            modifier = Modifier.fillMaxWidth().height(50.dp),
            shape = RoundedCornerShape(14.dp),
            colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.error),
        ) { Text("خروج از حساب", fontWeight = FontWeight.Bold) }
        Spacer(Modifier.height(12.dp))
    }
}

@Composable
private fun ProfileSectionCard(
    title: String,
    content: @Composable ColumnScope.() -> Unit,
) {
    Surface(
        shape = RoundedCornerShape(20.dp),
        color = MaterialTheme.colorScheme.surface,
        tonalElevation = 1.dp,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(18.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(14.dp))
            content()
        }
    }
}
