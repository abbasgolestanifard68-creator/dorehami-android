package ir.dorehami.app.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import ir.dorehami.app.data.SessionStore
import ir.dorehami.app.net.Api
import ir.dorehami.app.net.ApiResult
import kotlinx.coroutines.launch
import org.json.JSONObject

private data class InboxNotification(
    val id: String,
    val type: String,
    val title: String,
    val body: String,
    val createdAt: String,
    val readAt: String?,
)

@Composable
fun NotificationInboxScreen(store: SessionStore, onBack: () -> Unit) {
    var notifications by remember { mutableStateOf<List<InboxNotification>>(emptyList()) }
    var unreadCount by remember { mutableIntStateOf(0) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var refreshKey by remember { mutableIntStateOf(0) }
    var busyId by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    LaunchedEffect(store, refreshKey) {
        loading = true
        error = null
        when (val result = Api.getAuthed("/notifications", store)) {
            is ApiResult.Ok -> {
                val array = result.json.optJSONArray("notifications")
                notifications = if (array == null) emptyList() else
                    (0 until array.length()).map { index ->
                        val item = array.getJSONObject(index)
                        InboxNotification(
                            id = item.optString("id"),
                            type = item.optString("type"),
                            title = item.optString("title"),
                            body = item.optString("body"),
                            createdAt = item.optString("createdAt"),
                            readAt = item.optString("readAt").takeIf { it.isNotBlank() && it != "null" },
                        )
                    }
                unreadCount = result.json.optInt("unreadCount")
            }
            is ApiResult.Fail -> error = result.message
        }
        loading = false
    }

    Column(Modifier.fillMaxSize()) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Text("اعلان‌ها", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                Text(
                    if (unreadCount == 0) "همه اعلان‌ها خوانده شده‌اند" else "$unreadCount اعلان خوانده‌نشده",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (unreadCount > 0) {
                TextButton(
                    enabled = !loading && busyId == null,
                    onClick = {
                        scope.launch {
                            busyId = "all"
                            when (val result = Api.postAuthed("/notifications/read-all", JSONObject(), store)) {
                                is ApiResult.Ok -> refreshKey++
                                is ApiResult.Fail -> error = result.message
                            }
                            busyId = null
                        }
                    },
                ) { Text("خواندن همه") }
            }
            TextButton(onClick = onBack) { Text("بازگشت") }
        }
        HorizontalDivider()
        if (error != null) {
            Surface(
                modifier = Modifier.fillMaxWidth().padding(18.dp),
                shape = RoundedCornerShape(20.dp),
                color = MaterialTheme.colorScheme.errorContainer.copy(alpha = 0.35f),
                border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.error.copy(alpha = 0.25f)),
            ) {
                Column(Modifier.padding(20.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("دریافت اعلان‌ها ناموفق بود", style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.error)
                    Text(error!!, style = MaterialTheme.typography.bodySmall)
                    TextButton(onClick = { refreshKey++ }) { Text("تلاش دوباره") }
                }
            }
        } else if (loading) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator()
            }
        } else if (notifications.isEmpty()) {
            Box(Modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) {
                Surface(shape = RoundedCornerShape(22.dp), color = MaterialTheme.colorScheme.surface, tonalElevation = 1.dp) {
                    Column(Modifier.padding(horizontal = 28.dp, vertical = 30.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("🔔", style = MaterialTheme.typography.headlineMedium)
                        Text("فعلاً اعلانی ندارید", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        Text("اعلان‌های جدید حساب شما در این بخش نمایش داده می‌شوند.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(vertical = 8.dp),
            ) {
                items(notifications, key = { it.id }) { notification ->
                    Card(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 5.dp),
                        colors = CardDefaults.cardColors(
                            containerColor = if (notification.readAt == null)
                                MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.45f)
                            else MaterialTheme.colorScheme.surface,
                        ),
                    ) {
                        Column(Modifier.fillMaxWidth().padding(14.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(
                                    notification.title,
                                    modifier = Modifier.weight(1f),
                                    style = MaterialTheme.typography.titleMedium,
                                    fontWeight = FontWeight.SemiBold,
                                )
                                if (notification.readAt == null) {
                                    Text("جدید", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelSmall)
                                }
                            }
                            Spacer(Modifier.height(6.dp))
                            Text(notification.body, style = MaterialTheme.typography.bodyMedium)
                            if (notification.createdAt.isNotBlank()) {
                                Spacer(Modifier.height(6.dp))
                                Text(notification.createdAt, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            if (notification.readAt == null) {
                                Spacer(Modifier.height(4.dp))
                                TextButton(
                                    enabled = busyId == null,
                                    onClick = {
                                        scope.launch {
                                            busyId = notification.id
                                            when (val result = Api.postAuthed("/notifications/${notification.id}/read", JSONObject(), store)) {
                                                is ApiResult.Ok -> refreshKey++
                                                is ApiResult.Fail -> error = result.message
                                            }
                                            busyId = null
                                        }
                                    },
                                ) { Text("علامت‌گذاری به‌عنوان خوانده‌شده") }
                            }
                        }
                    }
                }
            }
        }
    }
}
