package ir.dorehami.app.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.widget.Toast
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import ir.dorehami.app.Config
import ir.dorehami.app.chat.ChatRepository
import ir.dorehami.app.chat.Conversation
import ir.dorehami.app.chat.ConversationKind
import ir.dorehami.app.data.SessionStore
import ir.dorehami.app.net.Api
import ir.dorehami.app.net.ApiResult
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

private enum class HomeSection(val title: String) {
    PRIVATE("چت خصوصی"), GROUPS("گروه‌ها"), TICKETS("تیکت‌ها")
}
private enum class BottomSection(val title: String, val icon: String) {
    MAP("نقشه", "📍"), FRIENDS("دوستان", "👥"), CALLS("تماس‌ها", "📞"), SUBSCRIPTION("اشتراک", "💳"), MORE("بیشتر", "☷")
}

@Composable
fun HomeScreen(
    name: String,
    repo: ChatRepository,
    store: SessionStore,
    hasBiometricCredential: Boolean,
    onRemoveBiometric: () -> Unit,
    onLogout: () -> Unit,
) {
    var tab by rememberSaveable { mutableIntStateOf(0) }
    var open by remember { mutableStateOf<Conversation?>(null) }
    var refresh by remember { mutableIntStateOf(0) }
    var confirmBiometricRemoval by remember { mutableStateOf(false) }
    var showProfile by remember { mutableStateOf(false) }
    var utilityPage by remember { mutableStateOf<String?>(null) }
    var subscriptionAvailable by rememberSaveable { mutableStateOf(false) }
    var walletAvailable by rememberSaveable { mutableStateOf(false) }
    var financeAvailable by rememberSaveable { mutableStateOf(false) }
    val drawerState = rememberDrawerState(DrawerValue.Closed)
    val scope = rememberCoroutineScope()
    val lifecycleOwner = LocalLifecycleOwner.current
    var isForeground by remember { mutableStateOf(lifecycleOwner.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) }

    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> isForeground = true
                Lifecycle.Event.ON_PAUSE -> isForeground = false
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer); isForeground = false }
    }

    LaunchedEffect(isForeground) {
        if (isForeground) {
            while (isActive) {
                when (val result = Api.getAuthed("/subscriptions/availability", store)) {
                    is ApiResult.Ok -> subscriptionAvailable = result.json.optBoolean("purchaseAvailable")
                    is ApiResult.Fail -> Unit
                }
                when (val walletResult = Api.getAuthed("/acquisition-wallet/me", store)) {
                    is ApiResult.Ok -> walletAvailable = true
                    is ApiResult.Fail -> if (walletResult.status == 403) walletAvailable = false
                }
                when (val financeResult = Api.getAuthed("/admin/finance/acquisition-withdrawals/payout-destinations", store)) {
                    is ApiResult.Ok -> financeAvailable = true
                    is ApiResult.Fail -> if (financeResult.status == 403) financeAvailable = false
                }
                delay(5 * 60 * 1000L)
            }
        }
    }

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
                    Text("دورهمی", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.ExtraBold, color = MaterialTheme.colorScheme.primary)
                    Text(if (name.isBlank()) "کاربر دورهمی" else name, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Spacer(Modifier.height(20.dp))
                    HorizontalDivider()
                    Spacer(Modifier.height(10.dp))
                    NavigationDrawerItem(
                        label = { Text("پروفایل") },
                        selected = showProfile,
                        onClick = { showProfile = true; utilityPage = null; scope.launch { drawerState.close() } },
                        icon = { Text("👤") },
                    )
                    if (walletAvailable) {
                        NavigationDrawerItem(
                            label = { Text("کیف پول مدیر جذب") },
                            selected = utilityPage == "کیف پول",
                            onClick = { utilityPage = "کیف پول"; showProfile = false; scope.launch { drawerState.close() } },
                            icon = { Text("💰") },
                        )
                    }
                    if (financeAvailable) {
                        NavigationDrawerItem(
                            label = { Text("مدیریت مالی") },
                            selected = utilityPage == "مدیریت مالی",
                            onClick = { utilityPage = "مدیریت مالی"; showProfile = false; scope.launch { drawerState.close() } },
                            icon = { Text("🧾") },
                        )
                    }
                    NavigationDrawerItem(
                        label = { Text("پشتیبانی") },
                        selected = utilityPage == "پشتیبانی",
                        onClick = { utilityPage = "پشتیبانی"; showProfile = false; scope.launch { drawerState.close() } },
                        icon = { Text("🎧") },
                    )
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
                                Box(contentAlignment = Alignment.Center) { Text("👤", style = MaterialTheme.typography.titleLarge) }
                            }
                            IconButton(onClick = { scope.launch { drawerState.open() } }) {
                                Text("☰", style = MaterialTheme.typography.headlineSmall, color = MaterialTheme.colorScheme.primary)
                            }
                            Spacer(Modifier.weight(1f))
                            Column(horizontalAlignment = Alignment.End) {
                                Text("دورهمی", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.ExtraBold, color = MaterialTheme.colorScheme.primary)
                                Text("آدم‌ها، نزدیک‌تر از همیشه", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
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
                    BottomSection.values().filter { it != BottomSection.SUBSCRIPTION || subscriptionAvailable }.forEach { section ->
                        NavigationBarItem(
                            selected = utilityPage == section.title,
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
                        accountUsername = store.accountUsername.orEmpty(),
                        hasBiometricCredential = hasBiometricCredential,
                        onRemoveBiometric = { confirmBiometricRemoval = true },
                        onLogout = onLogout,
                    )
                    utilityPage == "نقشه" -> MapScreen(store, onPurchaseAvailabilityChanged = { subscriptionAvailable = it }, onOpenSubscriptions = { utilityPage = "اشتراک" })
                    utilityPage == "اشتراک" -> SubscriptionScreen(store)
                    utilityPage == "کیف پول" -> AcquisitionWalletScreen(store)
                    utilityPage == "مدیریت مالی" -> AdminAcquisitionFinanceScreen(store)
                    utilityPage == "دوستان" -> if (Config.USE_FRIENDS_API) FriendsScreen(store) else {
                        UtilityPlaceholder("دوستان", "رابط و API دوستان آماده‌اند؛ اتصال شبکه پس از HTTPS Staging و موفقیت E2E فعال می‌شود.", "👥")
                    }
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
        Column(Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 14.dp)) {
            Text(title, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.ExtraBold)
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        content()
    }
}

@Composable
private fun HomeStoriesStrip(onOpen: () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(top = 10.dp, bottom = 6.dp)) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 18.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("استوری‌ها", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            Spacer(Modifier.weight(1f))
            Text("۲۴ ساعت", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Row(
            Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 14.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Surface(onClick = onOpen, shape = RoundedCornerShape(18.dp), color = MaterialTheme.colorScheme.surface, tonalElevation = 1.dp, modifier = Modifier.width(88.dp)) {
                Column(Modifier.padding(horizontal = 8.dp, vertical = 10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Surface(shape = CircleShape, color = MaterialTheme.colorScheme.primaryContainer, modifier = Modifier.size(54.dp)) {
                        Box(contentAlignment = Alignment.Center) { Text("+", style = MaterialTheme.typography.headlineMedium, color = MaterialTheme.colorScheme.primary) }
                    }
                    Spacer(Modifier.height(6.dp))
                    Text("استوری من", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold)
                }
            }
            Column(Modifier.width(210.dp).height(78.dp).padding(vertical = 4.dp), verticalArrangement = Arrangement.Center) {
                Text("استوری دوستان اینجا نمایش داده می‌شود", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text("فقط مخاطبان متقابل؛ با ماندگاری ۲۴ ساعت", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

@Composable
private fun UtilityPlaceholder(title: String, description: String, emoji: String) {
    Column(Modifier.fillMaxSize().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
        Text(emoji, style = MaterialTheme.typography.displayMedium)
        Spacer(Modifier.height(12.dp))
        Text(title, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(8.dp))
        Text(description, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun ProfileContent(
    name: String,
    accountUsername: String,
    hasBiometricCredential: Boolean,
    onRemoveBiometric: () -> Unit,
    onLogout: () -> Unit,
) {
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 22.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text("پروفایل من", modifier = Modifier.fillMaxWidth(), style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.ExtraBold)
        Spacer(Modifier.height(22.dp))
        Surface(shape = CircleShape, color = MaterialTheme.colorScheme.primaryContainer, modifier = Modifier.size(88.dp)) {
            Box(contentAlignment = Alignment.Center) { Text("👤", style = MaterialTheme.typography.headlineLarge) }
        }
        Spacer(Modifier.height(14.dp))
        Text(if (name.isBlank()) "کاربر دورهمی" else name, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
        Text("مدیریت اطلاعات و امنیت حساب", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
        Spacer(Modifier.height(18.dp))
        ProfileSectionCard("آدرس اختصاصی حساب") {
            val context = LocalContext.current
            val normalizedUsername = accountUsername.trim().removePrefix("@")
            Text(
                if (normalizedUsername.isBlank()) "آدرس حساب در این نشست در دسترس نیست."
                else "@$normalizedUsername",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.primary,
            )
            Spacer(Modifier.height(6.dp))
            Text(
                "این آدرس را برای دوستانتان بفرستید تا در دورهمی شما را پیدا کنند و درخواست دوستی بفرستند.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            if (normalizedUsername.isNotBlank()) {
                Spacer(Modifier.height(12.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(
                        onClick = {
                            val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                            clipboard.setPrimaryClip(ClipData.newPlainText("آدرس حساب دورهمی", "@$normalizedUsername"))
                            Toast.makeText(context, "آدرس حساب کپی شد.", Toast.LENGTH_SHORT).show()
                        },
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(14.dp),
                    ) { Text("کپی آدرس") }
                    Button(
                        onClick = {
                            val shareIntent = Intent(Intent.ACTION_SEND).apply {
                                type = "text/plain"
                                putExtra(Intent.EXTRA_TEXT, "آدرس حساب من در دورهمی: @$normalizedUsername")
                            }
                            context.startActivity(Intent.createChooser(shareIntent, "اشتراک‌گذاری آدرس حساب"))
                        },
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(14.dp),
                    ) { Text("اشتراک‌گذاری") }
                }
            }
        }
        Spacer(Modifier.height(14.dp))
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

@Composable
private fun ProfileSectionCard(title: String, content: @Composable ColumnScope.() -> Unit) {
    Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface, tonalElevation = 1.dp, modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(18.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(14.dp))
            content()
        }
    }
}
