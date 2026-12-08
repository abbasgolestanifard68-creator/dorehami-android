package ir.dorehami.app.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import ir.dorehami.app.data.SessionStore
import ir.dorehami.app.net.Api
import ir.dorehami.app.net.ApiResult
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

private data class AdminModerationItem(
    val id: String,
    val message: String,
    val reason: String,
    val details: String,
    val username: String,
    val status: String,
)

private fun moderationJson(result: ApiResult): JSONObject = when (result) {
    is ApiResult.Ok -> result.json
    is ApiResult.Fail -> throw IllegalStateException(result.message)
}

@Composable
fun ModerationAdminScreen(store: SessionStore, onBack: () -> Unit) {
    var capabilities by remember { mutableStateOf<Set<String>>(emptySet()) }
    var reports by remember { mutableStateOf<List<AdminModerationItem>>(emptyList()) }
    var appeals by remember { mutableStateOf<List<AdminModerationItem>>(emptyList()) }
    var selectedTab by remember { mutableIntStateOf(0) }
    var loading by remember { mutableStateOf(true) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var retry by remember { mutableIntStateOf(0) }
    var selected by remember { mutableStateOf<AdminModerationItem?>(null) }
    var selectedDecision by remember { mutableStateOf("") }
    var decisionReason by remember { mutableStateOf("") }
    var restrictionMinutes by remember { mutableStateOf("") }
    val scope = rememberCoroutineScope()

    fun parseItems(array: JSONArray?, appeal: Boolean): List<AdminModerationItem> {
        if (array == null) return emptyList()
        return (0 until array.length()).map { index ->
            val item = array.getJSONObject(index)
            AdminModerationItem(
                id = item.optString("id"),
                message = item.optString("messageText"),
                reason = item.optString(if (appeal) "reportReasonKey" else "reasonKey"),
                details = item.optString(if (appeal) "appealReason" else "details"),
                username = item.optString(if (appeal) "appellantUsername" else "reporterUsername"),
                status = item.optString("status"),
            )
        }
    }

    LaunchedEffect(store, retry) {
        loading = true
        error = null
        try {
            val caps = moderationJson(Api.getAuthed("/admin/moderation/reports/capabilities", store))
                .optJSONArray("capabilities") ?: JSONArray()
            capabilities = (0 until caps.length()).map { caps.getString(it) }.toSet()
            val canReadReports = "moderation.reports.read" in capabilities
            val canReadAppeals = "moderation.appeals.read" in capabilities
            if (canReadReports) {
                reports = parseItems(
                    moderationJson(Api.getAuthed("/admin/moderation/reports?status=pending", store)).optJSONArray("reports"),
                    false,
                )
            }
            if (canReadAppeals) {
                appeals = parseItems(
                    moderationJson(Api.getAuthed("/admin/moderation/reports/appeals?status=pending", store)).optJSONArray("appeals"),
                    true,
                )
            }
        } catch (failure: Exception) {
            error = failure.message ?: "دریافت صف رسیدگی ناموفق بود."
        } finally {
            loading = false
        }
    }

    val canReadReports = "moderation.reports.read" in capabilities
    val canReadAppeals = "moderation.appeals.read" in capabilities
    val canDecideReports = "moderation.reports.decide" in capabilities
    val canDecideAppeals = "moderation.appeals.decide" in capabilities

    Column(Modifier.fillMaxSize()) {
        Surface(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 8.dp),
            shape = RoundedCornerShape(20.dp),
            color = MaterialTheme.colorScheme.surface,
            tonalElevation = 1.dp,
        ) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = androidx.compose.ui.Alignment.CenterVertically,
            ) {
                TextButton(onClick = onBack) { Text("بازگشت") }
                Column(horizontalAlignment = androidx.compose.ui.Alignment.CenterHorizontally) {
                    Text("مرکز رسیدگی", style = MaterialTheme.typography.titleLarge)
                    Text("گزارش‌ها و اعتراض‌های در انتظار بررسی", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                TextButton(onClick = { retry++ }, enabled = !loading) { Text("بروزرسانی") }
            }
        }
        if (loading) {
            Box(Modifier.fillMaxSize(), contentAlignment = androidx.compose.ui.Alignment.Center) {
                CircularProgressIndicator()
            }
        } else if (error != null) {
            Surface(
                modifier = Modifier.fillMaxWidth().padding(18.dp),
                shape = RoundedCornerShape(20.dp),
                color = MaterialTheme.colorScheme.errorContainer.copy(alpha = 0.35f),
                border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.error.copy(alpha = 0.25f)),
            ) {
                Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("بارگذاری صف رسیدگی ناموفق بود", style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.error)
                    Text(error!!, style = MaterialTheme.typography.bodySmall)
                    TextButton(onClick = { retry++ }) { Text("تلاش دوباره") }
                }
            }
        } else if (!canReadReports && !canReadAppeals) {
            Box(Modifier.fillMaxSize().padding(24.dp), contentAlignment = androidx.compose.ui.Alignment.Center) {
                Surface(shape = RoundedCornerShape(22.dp), color = MaterialTheme.colorScheme.surface, tonalElevation = 1.dp) {
                    Column(Modifier.padding(24.dp), horizontalAlignment = androidx.compose.ui.Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("🔒", style = MaterialTheme.typography.headlineMedium)
                        Text("دسترسی محدود است", style = MaterialTheme.typography.titleMedium)
                        Text("حساب شما مجوز مشاهده صف رسیدگی را ندارد.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        } else {
            val tabs = buildList {
                if (canReadReports) add("گزارش‌ها")
                if (canReadAppeals) add("اعتراض‌ها")
            }
            if (tabs.size > 1) {
                TabRow(selectedTabIndex = selectedTab.coerceIn(0, tabs.lastIndex)) {
                    tabs.forEachIndexed { index, label -> Tab(selected = selectedTab == index, onClick = { selectedTab = index }, text = { Text(label) }) }
                }
            }
            val showingAppeals = canReadAppeals && (!canReadReports || selectedTab == 1)
            val itemsToShow = if (showingAppeals) appeals else reports
            if (itemsToShow.isEmpty()) {
                Box(Modifier.fillMaxSize().padding(24.dp), contentAlignment = androidx.compose.ui.Alignment.Center) {
                    Surface(shape = RoundedCornerShape(22.dp), color = MaterialTheme.colorScheme.surface, tonalElevation = 1.dp) {
                        Column(Modifier.padding(horizontal = 24.dp, vertical = 28.dp), horizontalAlignment = androidx.compose.ui.Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(if (showingAppeals) "⚖️" else "✓", style = MaterialTheme.typography.headlineMedium)
                            Text(if (showingAppeals) "اعتراضِ در انتظار بررسی ندارید" else "گزارشِ در انتظار رسیدگی ندارید", style = MaterialTheme.typography.titleMedium)
                            Text("موارد جدید پس از ثبت و دریافت از سرویس در این بخش نمایش داده می‌شوند.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            } else {
                LazyColumn(contentPadding = PaddingValues(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(itemsToShow, key = { it.id }) { item ->
                        Card(shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(14.dp)) {
                                Text(if (showingAppeals) "اعتراض مستقل" else "گزارش پیام", style = MaterialTheme.typography.titleMedium)
                                Text(item.message, style = MaterialTheme.typography.bodyMedium)
                                Spacer(Modifier.height(5.dp))
                                Text("ثبت‌کننده: " + item.username + " | علت: " + item.reason, style = MaterialTheme.typography.bodySmall)
                                if (item.details.isNotBlank()) Text(item.details, style = MaterialTheme.typography.bodySmall)
                                if ((!showingAppeals && canDecideReports) || (showingAppeals && canDecideAppeals)) {
                                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        TextButton(onClick = {
                                            selected = item
                                            error = null
                                            selectedDecision = if (showingAppeals) "overturned" else "confirmed"
                                            decisionReason = ""
                                            restrictionMinutes = ""
                                        }) { Text(if (showingAppeals) "لغو تصمیم قبلی" else "تأیید تخلف") }
                                        TextButton(onClick = {
                                            selected = item
                                            error = null
                                            selectedDecision = if (showingAppeals) "upheld" else "rejected"
                                            decisionReason = ""
                                            restrictionMinutes = "60"
                                        }) { Text(if (showingAppeals) "تأیید تصمیم قبلی" else "رد گزارش") }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (selected != null) {
        val appealMode = canReadAppeals && (!canReadReports || selectedTab == 1)
        AlertDialog(
            onDismissRequest = { if (!busy) selected = null },
            title = { Text(if (appealMode) "ثبت نتیجه اعتراض" else "ثبت نتیجه گزارش") },
            text = {
                Column {
                    if (error != null) {
                        Text(error!!, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                        Spacer(Modifier.height(6.dp))
                    }
                    Text(selected!!.message, style = MaterialTheme.typography.bodySmall)
                    Spacer(Modifier.height(8.dp))
                    OutlinedTextField(
                        value = decisionReason,
                        onValueChange = { decisionReason = it.take(240) },
                        label = { Text("دلیل مستند تصمیم (۵ تا ۲۴۰ نویسه)") },
                        minLines = 2,
                        maxLines = 4,
                    )
                    if (!appealMode && selectedDecision == "confirmed") {
                        Spacer(Modifier.height(8.dp))
                        OutlinedTextField(
                            value = restrictionMinutes,
                            onValueChange = { restrictionMinutes = it.filter(Char::isDigit).take(5) },
                            label = { Text("مدت محدودیت موقت به دقیقه (در صورت نیاز)") },
                            singleLine = true,
                        )
                        Text("مدت محدودیت فقط در صورت رسیدن تخلفات تأییدشده به آستانه اعمال می‌شود.", style = MaterialTheme.typography.labelSmall)
                    }
                }
            },
            confirmButton = {
                TextButton(
                    enabled = !busy && decisionReason.trim().length in 5..240 &&
                        (appealMode || selectedDecision != "confirmed" || restrictionMinutes.isBlank() || (restrictionMinutes.toIntOrNull() ?: 0) in 1..43200),
                    onClick = {
                        val item = selected!!
                        val reason = decisionReason.trim()
                        scope.launch {
                            busy = true
                            error = null
                            try {
                                val body = JSONObject().put("status", selectedDecision).put("reason", reason)
                                val path = if (appealMode) {
                                    "/admin/moderation/reports/appeals/${item.id}/decision"
                                } else {
                                    if (selectedDecision == "confirmed" && restrictionMinutes.isNotBlank()) body.put("restrictionDurationMinutes", restrictionMinutes.toInt())
                                    "/admin/moderation/reports/${item.id}/decision"
                                }
                                moderationJson(Api.postAuthed(path, body, store))
                                selected = null
                                retry++
                            } catch (failure: Exception) {
                                error = failure.message ?: "ثبت تصمیم ناموفق بود."
                            } finally {
                                busy = false
                            }
                        }
                    },
                ) { Text(if (busy) "در حال ثبت…" else "ثبت تصمیم") }
            },
            dismissButton = { TextButton(enabled = !busy, onClick = { selected = null }) { Text("انصراف") } },
        )
    }
}
