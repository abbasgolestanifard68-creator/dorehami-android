package ir.dorehami.app.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import ir.dorehami.app.data.SessionStore
import ir.dorehami.app.friends.*
import ir.dorehami.app.net.Api
import ir.dorehami.app.net.ApiResult
import org.json.JSONObject
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

private enum class FriendsTab(val title: String) {
    FRIENDS("دوستان"), INCOMING("دریافتی"), OUTGOING("ارسالی"), BLOCKED("مسدودها"), PRIVACY("حریم خصوصی"), MESSAGE_PRIVACY("پیام خصوصی")
}

@Composable
fun FriendsScreen(store: SessionStore, canStartDirectChat: Boolean = false, onStartDirectChat: (String) -> Unit = {}) {
    val repository = remember(store) { FriendsRepository(store) }
    val scope = rememberCoroutineScope()
    var selectedTab by remember { mutableStateOf(FriendsTab.FRIENDS) }
    var friends by remember { mutableStateOf(emptyList<FriendItem>()) }
    var incoming by remember { mutableStateOf(emptyList<FriendRequestItem>()) }
    var outgoing by remember { mutableStateOf(emptyList<FriendRequestItem>()) }
    var blocked by remember { mutableStateOf(emptyList<BlockedUserItem>()) }
    var visibility by remember { mutableStateOf(FriendRequestVisibility.EVERYONE) }
    var messageVisibility by remember { mutableStateOf("everyone") }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }
    var showAddDialog by remember { mutableStateOf(false) }
    var username by remember { mutableStateOf("") }
    var refreshKey by remember { mutableIntStateOf(0) }

    fun array(json: JSONObject, key: String): JSONArray = json.optJSONArray(key) ?: JSONArray()
    fun load() {
        scope.launch {
            loading = true
            error = null
            try {
                val result = when (selectedTab) {
                    FriendsTab.FRIENDS -> repository.friends()
                    FriendsTab.INCOMING -> repository.incoming()
                    FriendsTab.OUTGOING -> repository.outgoing()
                    FriendsTab.BLOCKED -> repository.blocked()
                    FriendsTab.PRIVACY -> repository.privacy()
                    FriendsTab.MESSAGE_PRIVACY -> Api.getAuthed("/messaging/privacy", store)
                }
                when (result) {
                is ApiResult.Ok -> {
                    val json = result.json
                    if (selectedTab == FriendsTab.FRIENDS && !canStartDirectChat) {
            Text(
                "شروع گفت‌وگوی واقعی پس از تأیید اتصال API در محیط آزمایشی فعال می‌شود.",
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        when (selectedTab) {
                        FriendsTab.FRIENDS -> friends = buildList {
                            val rows = array(json, "friends")
                            for (i in 0 until rows.length()) rows.optJSONObject(i)?.let {
                                add(FriendItem(it.optString("id"), it.optString("username"), it.optString("friendsSince").takeIf(String::isNotBlank)))
                            }
                        }
                        FriendsTab.INCOMING -> incoming = buildList {
                            val rows = array(json, "requests")
                            for (i in 0 until rows.length()) rows.optJSONObject(i)?.let {
                                add(FriendRequestItem(it.optString("id"), it.optString("userId"), it.optString("username"), it.optString("createdAt")))
                            }
                        }
                        FriendsTab.OUTGOING -> outgoing = buildList {
                            val rows = array(json, "requests")
                            for (i in 0 until rows.length()) rows.optJSONObject(i)?.let {
                                add(FriendRequestItem(it.optString("id"), it.optString("userId"), it.optString("username"), it.optString("createdAt")))
                            }
                        }
                        FriendsTab.BLOCKED -> blocked = buildList {
                            val rows = array(json, "blockedUsers")
                            for (i in 0 until rows.length()) rows.optJSONObject(i)?.let {
                                add(BlockedUserItem(it.optString("id"), it.optString("username"), it.optString("blockedAt")))
                            }
                        }
                        FriendsTab.PRIVACY -> visibility = FriendRequestVisibility.fromApi(json.optString("friendRequestVisibility"))
                        FriendsTab.MESSAGE_PRIVACY -> messageVisibility = json.optString("privateMessageVisibility", "everyone").takeIf { it in setOf("everyone", "friends_only", "nobody") } ?: "everyone"
                    }
                }
                    is ApiResult.Fail -> error = repository.message(result)
                }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                error = "بارگذاری اطلاعات دوستان انجام نشد. دوباره تلاش کنید."
            } finally {
                loading = false
            }
        }
    }

    LaunchedEffect(selectedTab, refreshKey) { load() }

    fun updateMessageVisibility(value: String) {
        scope.launch {
            loading = true
            error = null
            notice = null
            try {
                when (val result = Api.patchAuthed(
                    "/messaging/privacy",
                    JSONObject().put("privateMessageVisibility", value),
                    store,
                )) {
                    is ApiResult.Ok -> {
                        messageVisibility = result.json.optString("privateMessageVisibility", value)
                        notice = "دسترسی پیام خصوصی به‌روزرسانی شد."
                    }
                    is ApiResult.Fail -> error = result.message.ifBlank { "ذخیره تنظیمات انجام نشد." }
                }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                error = "ذخیره تنظیمات انجام نشد. اتصال را بررسی کنید."
            } finally {
                loading = false
            }
        }
    }

    fun perform(action: suspend () -> ApiResult) {
        scope.launch {
            loading = true
            error = null
            notice = null
            try {
                val result = action()
                when (result) {
                    is ApiResult.Ok -> {
                        notice = repository.message(result)
                        refreshKey++
                    }
                    is ApiResult.Fail -> error = repository.message(result)
                }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                error = "عملیات انجام نشد. اتصال را بررسی و دوباره تلاش کنید."
            } finally {
                loading = false
            }
        }
    }

    Column(Modifier.fillMaxSize()) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Text("مدیریت دوستان", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                Text("ارتباط‌ها و درخواست‌های دوستی شما", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            TextButton(onClick = { refreshKey++ }, enabled = !loading) { Text("تازه‌سازی") }
            if (selectedTab == FriendsTab.FRIENDS) {
                Button(onClick = { username = ""; showAddDialog = true }, enabled = !loading) { Text("افزودن") }
            }
        }
        ScrollableTabRow(selectedTabIndex = FriendsTab.values().indexOf(selectedTab), edgePadding = 8.dp) {
            FriendsTab.values().forEach { tab ->
                Tab(
                    selected = selectedTab == tab,
                    onClick = { if (!loading) selectedTab = tab },
                    text = { Text(tab.title) },
                )
            }
        }
        if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
        error?.let {
            Text(it, modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
        }
        notice?.let {
            Text(it, modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall)
        }
        when (selectedTab) {
            FriendsTab.FRIENDS -> {
                if (friends.isEmpty() && !loading && error == null) EmptyFriendsState("هنوز دوستی ثبت نشده است.", "با نام کاربری، درخواست دوستی بفرستید.")
                LazyColumn(contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(friends, key = { it.id }) { friend ->
                        FriendRow(friend.username, "دوست شما") {
                            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                TextButton(onClick = { onStartDirectChat(friend.id) }, enabled = !loading && canStartDirectChat) { Text("پیام") }
                                TextButton(onClick = { perform { repository.remove(friend.id) } }, enabled = !loading) { Text("حذف") }
                                TextButton(onClick = { perform { repository.block(friend.id) } }, enabled = !loading, colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.error)) { Text("مسدودسازی") }
                            }
                        }
                    }
                }
            }
            FriendsTab.INCOMING -> {
                if (incoming.isEmpty() && !loading && error == null) EmptyFriendsState("درخواست ورودی ندارید.", "درخواست‌های جدید در این بخش نمایش داده می‌شوند.")
                LazyColumn(contentPadding = PaddingValues(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(incoming, key = { it.id }) { request ->
                        FriendRow(request.username, "درخواست دوستی") {
                            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                TextButton(onClick = { perform { repository.accept(request.id) } }, enabled = !loading) { Text("پذیرش") }
                                TextButton(onClick = { perform { repository.reject(request.id) } }, enabled = !loading) { Text("رد") }
                            }
                        }
                    }
                }
            }
            FriendsTab.OUTGOING -> {
                if (outgoing.isEmpty() && !loading && error == null) EmptyFriendsState("درخواست ارسالی ندارید.", "درخواست‌هایی که فرستاده‌اید اینجا دیده می‌شوند.")
                LazyColumn(contentPadding = PaddingValues(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(outgoing, key = { it.id }) { request ->
                        FriendRow(request.username, "در انتظار پاسخ") {
                            TextButton(onClick = { perform { repository.cancel(request.id) } }, enabled = !loading) { Text("لغو درخواست") }
                        }
                    }
                }
            }
            FriendsTab.BLOCKED -> {
                if (blocked.isEmpty() && !loading && error == null) EmptyFriendsState("فهرست مسدودها خالی است.", "کاربرانی که مسدود می‌کنید اینجا قرار می‌گیرند.")
                LazyColumn(contentPadding = PaddingValues(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(blocked, key = { it.id }) { user ->
                        FriendRow(user.username, "مسدودشده") {
                            TextButton(onClick = { perform { repository.unblock(user.id) } }, enabled = !loading) { Text("رفع مسدودی") }
                        }
                    }
                }
            }
            FriendsTab.MESSAGE_PRIVACY -> { /* handled by dedicated privacy controls below */ }
            FriendsTab.MESSAGE_PRIVACY -> {
                val options = listOf(
                    Triple("everyone", "همه", "هر کاربر واجد شرایط می‌تواند گفت‌وگو را آغاز کند."),
                    Triple("friends_only", "فقط دوستان", "فقط دوستان پذیرفته‌شده می‌توانند پیام خصوصی بدهند."),
                    Triple("nobody", "هیچ‌کس", "شروع گفت‌وگوی خصوصی جدید برای شما بسته می‌شود."),
                )
                Column(Modifier.fillMaxWidth().padding(16.dp)) {
                    Text("چه کسانی بتوانند به شما پیام خصوصی بدهند؟", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    Spacer(Modifier.height(8.dp))
                    options.forEach { (value, label, description) ->
                        Surface(
                            modifier = Modifier.fillMaxWidth().padding(vertical = 5.dp).clickable(enabled = !loading && messageVisibility != value) {
                                updateMessageVisibility(value)
                            },
                            shape = RoundedCornerShape(14.dp),
                            color = MaterialTheme.colorScheme.surface,
                            tonalElevation = 1.dp,
                        ) {
                            Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                                RadioButton(
                                    selected = messageVisibility == value,
                                    onClick = { updateMessageVisibility(value) },
                                    enabled = !loading,
                                )
                                Spacer(Modifier.width(8.dp))
                                Column {
                                    Text(label, fontWeight = FontWeight.SemiBold)
                                    Text(description, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            }
                        }
                    }
                    Text("این تنظیم در سرور ذخیره و هنگام آغاز و ارسال پیام دوباره کنترل می‌شود.", modifier = Modifier.padding(top = 12.dp), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            FriendsTab.PRIVACY -> {
                Column(Modifier.fillMaxWidth().padding(16.dp)) {
                    Text("چه کسانی بتوانند برای شما درخواست دوستی بفرستند؟", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    Spacer(Modifier.height(8.dp))
                    FriendRequestVisibility.values().forEach { option ->
                        Surface(
                            modifier = Modifier.fillMaxWidth().padding(vertical = 5.dp).clickable(enabled = !loading) {
                                perform { repository.updatePrivacy(option) }
                            },
                            shape = RoundedCornerShape(14.dp),
                            color = MaterialTheme.colorScheme.surface,
                            tonalElevation = 1.dp,
                        ) {
                            Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                                RadioButton(selected = visibility == option, onClick = { perform { repository.updatePrivacy(option) } }, enabled = !loading)
                                Spacer(Modifier.width(8.dp))
                                Column {
                                    Text(option.label, fontWeight = FontWeight.SemiBold)
                                    Text(option.description, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            }
                        }
                    }
                    Text("تنظیمات در حساب شما و روی سرور ذخیره می‌شود.", modifier = Modifier.padding(top = 12.dp), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }

    if (showAddDialog) {
        AlertDialog(
            onDismissRequest = { showAddDialog = false },
            title = { Text("ارسال درخواست دوستی") },
            text = {
                Column {
                    Text("نام کاربری دقیق فرد را وارد کنید.")
                    Spacer(Modifier.height(8.dp))
                    OutlinedTextField(
                        value = username,
                        onValueChange = { username = it.trim().take(32) },
                        singleLine = true,
                        label = { Text("نام کاربری") },
                        placeholder = { Text("مثلاً ali_123") },
                    )
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        val value = username.trim()
                        if (value.length >= 3) {
                            showAddDialog = false
                            perform { repository.send(value) }
                        }
                    },
                    enabled = username.trim().length >= 3 && !loading,
                ) { Text("ارسال") }
            },
            dismissButton = { TextButton(onClick = { showAddDialog = false }) { Text("انصراف") } },
        )
    }
}

@Composable
private fun FriendRow(username: String, subtitle: String, actions: @Composable RowScope.() -> Unit) {
    Surface(shape = RoundedCornerShape(16.dp), color = MaterialTheme.colorScheme.surface, tonalElevation = 1.dp, modifier = Modifier.fillMaxWidth()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            Surface(shape = RoundedCornerShape(50), color = MaterialTheme.colorScheme.primaryContainer, modifier = Modifier.size(42.dp)) {
                Box(contentAlignment = Alignment.Center) { Text(username.take(1).uppercase(), color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Bold) }
            }
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(username, fontWeight = FontWeight.SemiBold)
                Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            actions()
        }
    }
}

@Composable
private fun EmptyFriendsState(title: String, subtitle: String) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        Spacer(Modifier.height(4.dp))
        Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}
