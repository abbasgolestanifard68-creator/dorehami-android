package ir.dorehami.app.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import ir.dorehami.app.data.SessionStore
import ir.dorehami.app.net.Api
import ir.dorehami.app.net.ApiResult
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

@Composable
fun SupportSafetyScreen(store: SessionStore) {
    val scope = rememberCoroutineScope()
    var subject by remember { mutableStateOf("") }
    var ticketBody by remember { mutableStateOf("") }
    var ticketCategory by remember { mutableStateOf("other") }
    var reportTarget by remember { mutableStateOf("") }
    var appealDecisionId by remember { mutableStateOf("") }
    var appealExplanation by remember { mutableStateOf("") }
    var reports by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var decisions by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var notices by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var reportCategory by remember { mutableStateOf("harassment") }
    var reportDescription by remember { mutableStateOf("") }
    var tickets by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var selectedTicket by remember { mutableStateOf<JSONObject?>(null) }
    var reply by remember { mutableStateOf("") }
    var status by remember { mutableStateOf("در حال دریافت اطلاعات…") }
    var busy by remember { mutableStateOf(false) }
    var ticketCategoryExpanded by remember { mutableStateOf(false) }
    var reportCategoryExpanded by remember { mutableStateOf(false) }

    fun loadNotices() {
        scope.launch {
            when (val result = Api.getAuthed("/safety/notices/mine", store)) {
                is ApiResult.Ok -> { val array = result.json.optJSONArray("items") ?: JSONArray(); notices = (0 until array.length()).mapNotNull { array.optJSONObject(it) } }
                is ApiResult.Fail -> status = result.message
            }
        }
    }
    fun loadDecisions() {
        scope.launch {
            when (val result = Api.getAuthed("/safety/decisions/mine", store)) {
                is ApiResult.Ok -> { val array = result.json.optJSONArray("items") ?: JSONArray(); decisions = (0 until array.length()).mapNotNull { array.optJSONObject(it) } }
                is ApiResult.Fail -> status = result.message
            }
        }
    }
    fun loadReports() {
        scope.launch {
            when (val result = Api.getAuthed("/safety/reports/mine", store)) {
                is ApiResult.Ok -> { val array = result.json.optJSONArray("items") ?: JSONArray(); reports = (0 until array.length()).mapNotNull { array.optJSONObject(it) } }
                is ApiResult.Fail -> status = result.message
            }
        }
    }
    fun loadTickets() {
        scope.launch {
            when (val result = Api.getAuthed("/support/tickets", store)) {
                is ApiResult.Ok -> {
                    val array = result.json.optJSONArray("items") ?: JSONArray()
                    tickets = (0 until array.length()).mapNotNull { array.optJSONObject(it) }
                    status = ""
                }
                is ApiResult.Fail -> status = result.message
            }
        }
    }
    LaunchedEffect(Unit) { loadTickets(); loadReports(); loadDecisions(); loadNotices() }

    val chosen = selectedTicket
    if (chosen != null) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(18.dp)) {
            TextButton(onClick = { selectedTicket = null; loadTickets() }) { Text("بازگشت به تیکت‌ها") }
            Text(chosen.optString("subject"), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(12.dp))
            val messages = chosen.optJSONArray("messages") ?: JSONArray()
            for (i in 0 until messages.length()) {
                val m = messages.optJSONObject(i) ?: continue
                Card(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                    Column(Modifier.padding(12.dp)) {
                        Text(if (m.optString("authorRole") == "staff") "پشتیبانی دورهمی" else "شما", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
                        Text(m.optString("body"))
                    }
                }
            }
            Spacer(Modifier.height(12.dp))
            OutlinedTextField(reply, { reply = it }, Modifier.fillMaxWidth(), label = { Text("پاسخ شما") }, minLines = 2)
            Button(
                enabled = reply.isNotBlank() && !busy,
                onClick = {
                    busy = true
                    scope.launch {
                        when (val result = Api.postAuthed("/support/tickets/${chosen.optString("id")}/messages", JSONObject().put("body", reply), store)) {
                            is ApiResult.Ok -> { reply = ""; status = "پاسخ شما ثبت شد."; }
                            is ApiResult.Fail -> status = result.message
                        }
                        busy = false
                        val refreshed = Api.getAuthed("/support/tickets/${chosen.optString("id")}", store)
                        if (refreshed is ApiResult.Ok) selectedTicket = refreshed.json
                    }
                },
            ) { Text("ارسال پاسخ") }
            if (status.isNotBlank()) Text(status, color = MaterialTheme.colorScheme.error)
        }
        return
    }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(18.dp)) {
        Text("پشتیبانی و امنیت", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.ExtraBold)
        Text("درخواستت را ثبت کن یا تخلفی را برای بررسی گزارش بده.", color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.height(18.dp))
        Text("ثبت تیکت پشتیبانی", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        OutlinedTextField(subject, { subject = it }, Modifier.fillMaxWidth(), label = { Text("موضوع") }, singleLine = true)
        Spacer(Modifier.height(8.dp))
        Box(Modifier.fillMaxWidth()) {
            OutlinedButton(onClick = { ticketCategoryExpanded = true }, modifier = Modifier.fillMaxWidth()) { Text("دسته‌بندی: " + when(ticketCategory) { "account" -> "حساب کاربری"; "technical" -> "مشکل فنی"; "privacy" -> "حریم خصوصی"; "billing" -> "مالی"; "safety" -> "امنیت"; else -> "سایر" }) }
            DropdownMenu(expanded = ticketCategoryExpanded, onDismissRequest = { ticketCategoryExpanded = false }) {
                listOf("account" to "حساب کاربری","technical" to "مشکل فنی","privacy" to "حریم خصوصی","billing" to "مالی","safety" to "امنیت","other" to "سایر").forEach { (value,label) -> DropdownMenuItem(text = { Text(label) }, onClick = { ticketCategory = value; ticketCategoryExpanded = false }) }
            }
        }
        Spacer(Modifier.height(8.dp))
        OutlinedTextField(ticketBody, { ticketBody = it }, Modifier.fillMaxWidth(), label = { Text("شرح درخواست") }, minLines = 3)
        Button(
            enabled = subject.isNotBlank() && ticketBody.isNotBlank() && !busy,
            modifier = Modifier.fillMaxWidth(),
            onClick = {
                busy = true
                scope.launch {
                    when (val result = Api.postAuthed("/support/tickets", JSONObject().put("subject", subject).put("category", ticketCategory).put("body", ticketBody), store)) {
                        is ApiResult.Ok -> { subject = ""; ticketBody = ""; status = "تیکت با موفقیت ثبت شد."; loadTickets() }
                        is ApiResult.Fail -> status = result.message
                    }
                    busy = false
                }
            },
        ) { Text("ثبت تیکت") }

        Spacer(Modifier.height(24.dp))
        HorizontalDivider()
        Spacer(Modifier.height(16.dp))
        Text("گزارش مزاحمت یا تخلف", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        Text("گزارش‌ها ابتدا بررسی می‌شوند و ثبت گزارش به‌تنهایی موجب جریمه نمی‌شود.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.height(8.dp))
        OutlinedTextField(reportTarget, { reportTarget = it }, Modifier.fillMaxWidth(), label = { Text("نام کاربری فرد موردنظر") }, singleLine = true)
        Spacer(Modifier.height(8.dp))
        Box(Modifier.fillMaxWidth()) {
            OutlinedButton(onClick = { reportCategoryExpanded = true }, modifier = Modifier.fillMaxWidth()) { Text("نوع تخلف: " + when(reportCategory) { "harassment" -> "مزاحمت"; "threats" -> "تهدید"; "insults" -> "توهین"; "impersonation" -> "جعل هویت"; "inappropriate_content" -> "محتوای نامناسب"; "spam" -> "هرزنامه"; else -> "سایر" }) }
            DropdownMenu(expanded = reportCategoryExpanded, onDismissRequest = { reportCategoryExpanded = false }) {
                listOf("harassment" to "مزاحمت","threats" to "تهدید","insults" to "توهین","impersonation" to "جعل هویت","inappropriate_content" to "محتوای نامناسب","spam" to "هرزنامه","other" to "سایر").forEach { (value,label) -> DropdownMenuItem(text = { Text(label) }, onClick = { reportCategory = value; reportCategoryExpanded = false }) }
            }
        }
        Spacer(Modifier.height(8.dp))
        OutlinedTextField(reportDescription, { reportDescription = it }, Modifier.fillMaxWidth(), label = { Text("شرح اتفاق و زمان تقریبی") }, minLines = 3)
        Spacer(Modifier.height(14.dp))
        Text("گزارش‌های ثبت‌شده من", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
        reports.forEach { report ->
            Card(Modifier.fillMaxWidth().padding(vertical = 3.dp)) {
                Column(Modifier.padding(12.dp)) {
                    Text("گزارش: ${report.optString("category")} — ${report.optString("status")}")
                     
                }
            }
        }
        Text("پیام‌های تذکر و اطلاعیه‌های امنیتی", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
        if (notices.isEmpty()) Text("پیام تذکر ثبت‌شده‌ای ندارید.", color = MaterialTheme.colorScheme.onSurfaceVariant)
        notices.forEach { notice ->
            Card(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                Column(Modifier.padding(12.dp)) {
                    Text(notice.optString("title"), fontWeight = FontWeight.Bold)
                    Text(notice.optString("body"))
                    Text("تاریخ ارسال: " + notice.optString("sent_at"), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
        Text("تصمیم‌های مربوط به حساب من", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
        decisions.forEach { decision ->
            Card(Modifier.fillMaxWidth().padding(vertical = 3.dp)) {
                Column(Modifier.padding(12.dp)) {
                    Text("تخلف تأییدشده — ${decision.optString("category")}")
                    Text("شناسه تصمیم: ${decision.optString("decision_id")}", style = MaterialTheme.typography.bodySmall)
                    TextButton(onClick = { appealDecisionId = decision.optString("decision_id") }) { Text("انتخاب برای اعتراض") }
                }
            }
        }
        OutlinedTextField(appealDecisionId, { appealDecisionId = it }, Modifier.fillMaxWidth(), label = { Text("شناسه تصمیم برای اعتراض") }, singleLine = true)
        OutlinedTextField(appealExplanation, { appealExplanation = it }, Modifier.fillMaxWidth(), label = { Text("دلیل اعتراض") }, minLines = 2)
        OutlinedButton(
            enabled = appealDecisionId.isNotBlank() && appealExplanation.length >= 10 && !busy,
            modifier = Modifier.fillMaxWidth(),
            onClick = {
                busy = true
                scope.launch {
                    when (val result = Api.postAuthed("/safety/decisions/$appealDecisionId/appeals", JSONObject().put("explanation", appealExplanation), store)) {
                        is ApiResult.Ok -> { appealDecisionId = ""; appealExplanation = ""; status = "اعتراض ثبت شد." }
                        is ApiResult.Fail -> status = result.message
                    }
                    busy = false
                }
            },
        ) { Text("ثبت اعتراض") }

        Button(
            enabled = reportTarget.isNotBlank() && reportDescription.length >= 10 && !busy,
            modifier = Modifier.fillMaxWidth(),
            onClick = {
                busy = true
                scope.launch {
                    when (val result = Api.postAuthed("/safety/reports", JSONObject().put("reportedUsername", reportTarget.trim()).put("category", reportCategory).put("description", reportDescription.trim()), store)) {
                        is ApiResult.Ok -> { reportTarget = ""; reportDescription = ""; status = "گزارش برای بررسی ثبت شد."; loadReports() }
                        is ApiResult.Fail -> status = result.message
                    }
                    busy = false
                }
            },
        ) { Text("ثبت گزارش تخلف") }

        Spacer(Modifier.height(24.dp))
        HorizontalDivider()
        Spacer(Modifier.height(14.dp))
        Text("تیکت‌های من", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        if (tickets.isEmpty()) Text("هنوز تیکتی ثبت نکرده‌اید.", color = MaterialTheme.colorScheme.onSurfaceVariant)
        tickets.forEach { ticket ->
            Card(
                onClick = {
                    scope.launch {
                        when (val result = Api.getAuthed("/support/tickets/${ticket.optString("id")}", store)) {
                            is ApiResult.Ok -> selectedTicket = result.json
                            is ApiResult.Fail -> status = result.message
                        }
                    }
                },
                modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
                shape = RoundedCornerShape(14.dp),
            ) {
                Column(Modifier.padding(14.dp)) {
                    Text(ticket.optString("subject"), fontWeight = FontWeight.Bold)
                    Text("وضعیت: ${ticket.optString("status")}", style = MaterialTheme.typography.bodySmall)
                }
            }
        }
        if (status.isNotBlank()) {
            Spacer(Modifier.height(8.dp))
            Text(status, color = MaterialTheme.colorScheme.primary)
        }
        Spacer(Modifier.height(20.dp))
    }
}
