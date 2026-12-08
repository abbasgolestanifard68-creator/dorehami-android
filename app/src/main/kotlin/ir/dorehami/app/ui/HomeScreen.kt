package ir.dorehami.app.ui

import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import ir.dorehami.app.Config
import ir.dorehami.app.chat.ChatRepository
import ir.dorehami.app.chat.Conversation
import ir.dorehami.app.chat.ConversationKind
import ir.dorehami.app.data.SessionStore
import ir.dorehami.app.maps.MapSubscriptionScreen
import ir.dorehami.app.net.Api
import ir.dorehami.app.net.ApiResult
import kotlinx.coroutines.launch

private enum class HomeSection(val title: String) {
    PRIVATE("چت خصوصی"), GROUPS("گروه‌ها"), TICKETS("تیکت‌ها")
}
private enum class BottomSection(val title: String, val icon: String) {
    MAP("نقشه", "📍"), FRIENDS("دوستان", "👥"), CALLS("تماس‌ها", "📞"), MORE("بیشتر", "☷")
}

@Composable
fun HomeScreen(
    name: String,
    repo: ChatRepository,
    store: SessionStore,
    hasBiometricCredential: Boolean,
    onRemoveBiometric: () -> Unit,
    onLogout: () -> Unit,
    allowAdminTools: Boolean = true,
    allowNotifications: Boolean = true,
) {
    var tab by rememberSaveable { mutableIntStateOf(0) }
    var open by remember { mutableStateOf<Conversation?>(null) }
    var refresh by remember { mutableIntStateOf(0) }
    var confirmBiometricRemoval by remember { mutableStateOf(false) }
    var showProfile by remember { mutableStateOf(false) }
    var utilityPage by remember { mutableStateOf<String?>(null) }
    var moderationAdminAvailable by remember { mutableStateOf(false) }
    var unreadNotificationCount by remember { mutableIntStateOf(0) }
    var notificationRefreshKey by remember { mutableIntStateOf(0) }
    LaunchedEffect(store, allowNotifications, notificationRefreshKey) {
        unreadNotificationCount = 0
        if (allowNotifications) {
            when (val result = Api.getAuthed("/notifications", store)) {
                is ApiResult.Ok -> unreadNotificationCount = result.json.optInt("unreadCount").coerceAtLeast(0)
                is ApiResult.Fail -> unreadNotificationCount = 0
            }
        }
    }
    LaunchedEffect(store, allowAdminTools) {
        moderationAdminAvailable = false
        if (allowAdminTools) {
            moderationAdminAvailable = when (val result = Api.getAuthed("/admin/moderation/reports/capabilities", store)) {
                is ApiResult.Ok -> {
                    val values = result.json.optJSONArray("capabilities")
                    values != null && (0 until values.length()).any { index ->
                        values.optString(index) in setOf("moderation.reports.read", "moderation.appeals.read", "moderation.reports.decide", "moderation.appeals.decide")
                    }
                }
                is ApiResult.Fail -> false
            }
        }
    }
    val drawerState = rememberDrawerState(DrawerValue.Closed)
    val scope = rememberCoroutineScope()

    val current = open
    if (current != null) {
        ChatScreen(repo, current) { open = null; refresh++ }
        return
    }

    ModalNavigationDrawer(
        drawerState = drawerState,
        gesturesEnabled = utilityPage == null && !showProfile,
        drawerContent = {
            ModalDrawerSheet {
                Column(Modifier.fillMaxHeight().padding(horizontal = 16.dp)) {
                    Spacer(Modifier.height(28.dp))
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        DorehamiBrandMark(size = 52.dp)
                        Column {
                            Text("دورهمی", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.ExtraBold, color = MaterialTheme.colorScheme.primary)
                            Text(if (name.isBlank()) "کاربر دورهمی" else name, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                    Spacer(Modifier.height(20.dp))
                    HorizontalDivider()
                    Spacer(Modifier.height(10.dp))
                    NavigationDrawerItem(
                        label = { Text("پروفایل") },
                        selected = showProfile,
                        onClick = { showProfile = true; utilityPage = null; scope.launch { drawerState.close() } },
                        icon = { Text("👤") },
                    )
                    if (allowNotifications) {
                        NavigationDrawerItem(
                            label = {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Text("اعلان‌ها")
                                    if (unreadNotificationCount > 0) {
                                        Badge { Text(if (unreadNotificationCount > 99) "۹۹+" else unreadNotificationCount.toString()) }
                                    }
                                }
                            },
                            selected = utilityPage == "اعلان‌ها",
                            onClick = { utilityPage = "اعلان‌ها"; showProfile = false; scope.launch { drawerState.close() } },
                            icon = { Text("🔔") },
                        )
                    }
                    NavigationDrawerItem(
                        label = { Text("پشتیبانی") },
                        selected = utilityPage == "پشتیبانی",
                        onClick = { utilityPage = "پشتیبانی"; showProfile = false; scope.launch { drawerState.close() } },
                        icon = { Text("🎧") },
                    )
                    if (moderationAdminAvailable) {
                        NavigationDrawerItem(
                            label = { Text("مدیریت گزارش‌ها") },
                            selected = utilityPage == "مدیریت گزارش‌ها",
                            onClick = { utilityPage = "مدیریت گزارش‌ها"; showProfile = false; scope.launch { drawerState.close() } },
                            icon = { Text("🛡️") },
                        )
                    }
                    NavigationDrawerItem(
                        label = { Text("تنظیمات") },
                        selected = utilityPage == "تنظیمات",
                        onClick = { utilityPage = "تنظیمات"; showProfile = false; scope.launch { drawerState.close() } },
                        icon = { Text("⚙️") },
                    )
                    Spacer(Modifier.weight(1f))
                    HorizontalDivider()
                    Spacer(Modifier.height(10.dp))
                    Text("سایر امکانات", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text("گزینه‌های تکمیلی پس از اتصال سرویس‌ها فعال می‌شوند.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Spacer(Modifier.height(20.dp))
                }
            }
        },
    ) {
        Scaffold(
            containerColor = MaterialTheme.colorScheme.background,
            topBar = {
                Column {
                    Surface(color = MaterialTheme.colorScheme.surface, tonalElevation = 1.dp) {
                        Row(
                            Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 12.dp, vertical = 7.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Surface(
                                onClick = { showProfile = true; utilityPage = null },
                                shape = CircleShape,
                                color = MaterialTheme.colorScheme.primaryContainer,
                                modifier = Modifier.size(42.dp),
                            ) {
                                DorehamiAvatar(name, 42.dp)
                            }
                            IconButton(onClick = { scope.launch { drawerState.open() } }) {
                                Text("☰", style = MaterialTheme.typography.headlineSmall, color = MaterialTheme.colorScheme.primary)
                            }
                            Spacer(Modifier.weight(1f))
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                                Column(horizontalAlignment = Alignment.End) {
                                    Text("دورهمی", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.ExtraBold, color = MaterialTheme.colorScheme.primary)
                                    Text("آدم‌ها، نزدیک‌تر از همیشه", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                DorehamiBrandMark(size = 38.dp)
                            }
                        }
                    }
                    if (!showProfile && utilityPage == null) {
                        TabRow(selectedTabIndex = tab) {
                            HomeSection.values().forEachIndexed { index, section ->
                                Tab(
                                    selected = tab == index,
                                    onClick = { tab = index },
                                    text = { Text(section.title, fontWeight = if (tab == index) FontWeight.Bold else FontWeight.Normal) },
                                )
                            }
                        }
                    }
                }
            },
            bottomBar = {
                NavigationBar(containerColor = MaterialTheme.colorScheme.surface, tonalElevation = 8.dp) {
                    BottomSection.values().forEach { section ->
                        NavigationBarItem(
                            selected = utilityPage == section.title,
                            colors = NavigationBarItemDefaults.colors(
                                selectedIconColor = MaterialTheme.colorScheme.primary,
                                selectedTextColor = MaterialTheme.colorScheme.primary,
                                indicatorColor = MaterialTheme.colorScheme.primaryContainer,
                                unselectedIconColor = MaterialTheme.colorScheme.onSurfaceVariant,
                                unselectedTextColor = MaterialTheme.colorScheme.onSurfaceVariant,
                            ),
                            onClick = {
                                when (section) {
                                    BottomSection.MORE -> scope.launch { drawerState.open() }
                                    else -> { utilityPage = section.title; showProfile = false }
                                }
                            },
                            icon = { Text(section.icon) },
                            label = { Text(section.title) },
                        )
                    }
                }
            },
        ) { inner ->
            Box(Modifier.fillMaxSize().padding(inner)) {
                when {
                    showProfile -> ProfileContent(
                        name = name,
                        hasBiometricCredential = hasBiometricCredential,
                        onRemoveBiometric = { confirmBiometricRemoval = true },
                        onLogout = onLogout,
                    )
                    utilityPage == "نقشه" -> MapSubscriptionScreen(store)
                    utilityPage == "دوستان" -> if (Config.USE_FRIENDS_API) FriendsScreen(store) else {
                        UtilityPlaceholder("دوستان", "رابط و API دوستان آماده‌اند؛ اتصال شبکه پس از HTTPS Staging و موفقیت E2E فعال می‌شود.", "👥")
                    }
                    utilityPage == "مدیریت گزارش‌ها" -> ModerationAdminScreen(store) { utilityPage = null }
                    utilityPage == "اعلان‌ها" -> NotificationInboxScreen(store) { utilityPage = null; notificationRefreshKey++ }
                    utilityPage == "تماس‌ها" -> UtilityPlaceholder("تماس‌ها", "تماس صوتی و تصویری پس از تکمیل signaling، TURN و آزمون شبکه فعال می‌شود.", "📞")
                    utilityPage == "استوری" -> UtilityPlaceholder("استوری", "استوری‌ها فقط برای دوستان/مخاطبان متقابل نمایش داده می‌شوند و پس از ۲۴ ساعت منقضی خواهند شد. اتصال واقعی هنوز آماده نیست.", "⭕")
                    utilityPage == "پشتیبانی" -> UtilityPlaceholder("پشتیبانی", "گفت‌وگوی پشتیبانی و تیکت‌ها پس از اتصال سرویس عملیاتی در این بخش قرار می‌گیرند.", "🎧")
                    utilityPage == "تنظیمات" -> UtilityPlaceholder("تنظیمات", "تنظیمات حساب، حریم خصوصی و اعلان‌ها پس از اتصال به API در این بخش فعال می‌شوند.", "⚙️")
                    else -> Column(Modifier.fillMaxSize()) {
                        HomeStoriesStrip { utilityPage = "استوری" }
                        when (tab) {
                            0 -> HomeTabHeader("چت خصوصی", "گفتگوهای خصوصی شما") {
                                ChatListScreen(repo, refresh, ConversationKind.DIRECT) { open = it }
                            }
                            1 -> HomeTabHeader("گروه‌ها", "سیاست مصوب نگهداری محتوای گروه ۲۴ ساعت است؛ اجرای خودکار پس از تکمیل backend فعال می‌شود.") {
                                ChatListScreen(repo, refresh, ConversationKind.GROUP) { open = it }
                            }
                            else -> UtilityPlaceholder("تیک‌ها", "درخواست‌های پشتیبانی و پیگیری پاسخ‌ها در این بخش قرار می‌گیرند.", "🎫")
                        }
                    }
                }
            }
        }
    }

    if (confirmBiometricRemoval) {
        AlertDialog(
            onDismissRequest = { confirmBiometricRemoval = false },
            title = { Text("حذف ورود زیست‌سنجی") },
            text = { Text("کلید ورود با اثر انگشت این دستگاه از حساب شما حذف می‌شود. برای ورود بعدی می‌توانید از رمز عبور استفاده کنید.") },
            confirmButton = {
                TextButton(onClick = { confirmBiometricRemoval = false; onRemoveBiometric() }) { Text("حذف") }
            },
            dismissButton = { TextButton(onClick = { confirmBiometricRemoval = false }) { Text("انصراف") } },
        )
    }
}

@Composable
private fun HomeTabHeader(title: String, subtitle: String, content: @Composable () -> Unit) {
    Column(Modifier.fillMaxSize()) {
        Surface(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
            shape = RoundedCornerShape(20.dp),
            color = MaterialTheme.colorScheme.surface,
            tonalElevation = 1.dp,
            border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        ) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 14.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = MaterialTheme.colorScheme.primaryContainer,
                    modifier = Modifier.size(44.dp),
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Text(
                            when (title) {
                                "گروه‌ها" -> "👥"
                                "تیکت‌ها" -> "🎫"
                                else -> "💬"
                            },
                            style = MaterialTheme.typography.titleLarge,
                        )
                    }
                }
                Column(Modifier.weight(1f)) {
                    Text(title, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.ExtraBold)
                    Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
        content()
    }
}

@Composable
private fun HomeStoriesStrip(onOpen: () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 4.dp)) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 2.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("استوری‌ها", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            Spacer(Modifier.weight(1f))
            Surface(
                shape = RoundedCornerShape(50),
                color = MaterialTheme.colorScheme.secondaryContainer,
            ) {
                Text(
                    "ماندگاری ۲۴ ساعت",
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSecondaryContainer,
                )
            }
        }
        Row(
            Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 14.dp, vertical = 9.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Surface(
                onClick = onOpen,
                shape = RoundedCornerShape(20.dp),
                color = MaterialTheme.colorScheme.surface,
                tonalElevation = 2.dp,
                modifier = Modifier.width(104.dp).border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(20.dp)),
            ) {
                Column(
                    Modifier.padding(horizontal = 8.dp, vertical = 11.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(7.dp),
                ) {
                    Box(contentAlignment = Alignment.BottomEnd) {
                        Surface(
                            shape = CircleShape,
                            color = MaterialTheme.colorScheme.primaryContainer,
                            modifier = Modifier.size(58.dp).border(2.dp, MaterialTheme.colorScheme.primary, CircleShape),
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Text("+", style = MaterialTheme.typography.headlineMedium, color = MaterialTheme.colorScheme.primary)
                            }
                        }
                        Surface(
                            shape = CircleShape,
                            color = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.size(21.dp),
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Text("+", color = MaterialTheme.colorScheme.onPrimary, style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                    Text("استوری من", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold)
                }
            }
            Surface(
                shape = RoundedCornerShape(20.dp),
                color = MaterialTheme.colorScheme.surfaceVariant,
                modifier = Modifier.width(232.dp).height(94.dp),
            ) {
                Column(
                    Modifier.fillMaxSize().padding(horizontal = 14.dp, vertical = 11.dp),
                    verticalArrangement = Arrangement.Center,
                ) {
                    Text("لحظه‌های دوستان", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                    Spacer(Modifier.height(4.dp))
                    Text(
                        "استوری‌های دوستان متقابل پس از اتصال سرویس اینجا نمایش داده می‌شوند.",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
    }
}

@Composable
private fun UtilityPlaceholder(title: String, description: String, emoji: String) {
    Column(Modifier.fillMaxSize().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
        Surface(
            shape = RoundedCornerShape(28.dp),
            color = MaterialTheme.colorScheme.surface,
            tonalElevation = 2.dp,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(
                Modifier.padding(horizontal = 24.dp, vertical = 30.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Surface(
                    shape = CircleShape,
                    color = MaterialTheme.colorScheme.primaryContainer,
                    modifier = Modifier.size(88.dp),
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Text(emoji, style = MaterialTheme.typography.displaySmall)
                    }
                }
                Spacer(Modifier.height(18.dp))
                Text(title, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                Spacer(Modifier.height(8.dp))
                Text(description, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

@Composable
private fun ProfileContent(
    name: String,
    hasBiometricCredential: Boolean,
    onRemoveBiometric: () -> Unit,
    onLogout: () -> Unit,
) {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
    Column(
        Modifier.widthIn(max = 640.dp).fillMaxWidth()
            .verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 22.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text("پروفایل من", modifier = Modifier.fillMaxWidth(), style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.ExtraBold)
        Spacer(Modifier.height(18.dp))
        Surface(
            modifier = Modifier.fillMaxWidth().border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(24.dp)),
            shape = RoundedCornerShape(24.dp),
            color = MaterialTheme.colorScheme.surface,
            tonalElevation = 1.dp,
        ) {
            Column(
                Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Surface(shape = CircleShape, color = MaterialTheme.colorScheme.primaryContainer, modifier = Modifier.size(92.dp)) {
                    Box(contentAlignment = Alignment.Center) { DorehamiAvatar(name, 92.dp) }
                }
                Spacer(Modifier.height(14.dp))
                Text(if (name.isBlank()) "کاربر دورهمی" else name, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                Text("مدیریت اطلاعات و امنیت حساب", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
            }
        }
        Spacer(Modifier.height(22.dp))
        ProfileSectionCard("امنیت حساب") {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("ورود با اثر انگشت", style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold)
                    Spacer(Modifier.height(3.dp))
                    Text("کلید امن این دستگاه", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                Surface(shape = RoundedCornerShape(50), color = if (hasBiometricCredential) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceVariant) {
                    Text(if (hasBiometricCredential) "فعال" else "غیرفعال", modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp), color = if (hasBiometricCredential) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.labelLarge)
                }
            }
            if (hasBiometricCredential) {
                Spacer(Modifier.height(14.dp))
                HorizontalDivider()
                Spacer(Modifier.height(12.dp))
                OutlinedButton(onClick = onRemoveBiometric, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp)) {
                    Text("حذف ورود با اثر انگشت این دستگاه")
                }
            }
        }
        Spacer(Modifier.height(14.dp))
        ProfileSectionCard("حریم خصوصی و اطلاعات") {
            Text("تنظیمات نمایش وضعیت آنلاین، اطلاعات پروفایل و ارتباط‌ها پس از اتصال به API در این بخش تکمیل می‌شوند.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Spacer(Modifier.height(24.dp))
        OutlinedButton(onClick = onLogout, modifier = Modifier.fillMaxWidth().height(50.dp), shape = RoundedCornerShape(14.dp), colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.error)) {
            Text("خروج از حساب", fontWeight = FontWeight.Bold)
        }
        Spacer(Modifier.height(12.dp))
    }
    }
}

@Composable
private fun ProfileSectionCard(title: String, content: @Composable ColumnScope.() -> Unit) {
    Surface(
        shape = RoundedCornerShape(22.dp),
        color = MaterialTheme.colorScheme.surface,
        tonalElevation = 1.dp,
        modifier = Modifier.fillMaxWidth().border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(22.dp)),
    ) {
        Column(Modifier.padding(20.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(14.dp))
            content()
        }
    }
}
