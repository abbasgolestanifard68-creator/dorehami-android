package ir.dorehami.app.ui

import androidx.compose.foundation.layout.*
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
import org.json.JSONObject
import java.text.NumberFormat
import java.util.Locale

private data class FinancePayoutDestination(
    val id: String,
    val managerId: String,
    val maskedSheba: String,
    val holderName: String,
)

private data class FinanceWithdrawal(
    val id: String,
    val managerId: String,
    val amountIrr: Long,
    val status: String,
    val maskedSheba: String,
    val rejectionReason: String?,
)

private fun financeToman(amountIrr: Long): String =
    NumberFormat.getNumberInstance(Locale("fa", "IR")).format(amountIrr / 10) + " تومان"

private fun financeStatus(status: String): String = when (status) {
    "submitted" -> "در انتظار بررسی"
    "under_review" -> "در حال بررسی"
    "approved" -> "تأییدشده؛ منتظر واریز"
    "processing" -> "در حال واریز"
    "paid" -> "پرداخت‌شده"
    "rejected" -> "ردشده"
    "cancelled" -> "لغوشده"
    "failed" -> "ناموفق"
    else -> status
}

@Composable
fun AdminAcquisitionFinanceScreen(store: SessionStore) {
    val scope = rememberCoroutineScope()
    var loading by remember { mutableStateOf(true) }
    var busyId by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var destinations by remember { mutableStateOf(emptyList<FinancePayoutDestination>()) }
    var withdrawals by remember { mutableStateOf(emptyList<FinanceWithdrawal>()) }
    val rejectionReasons = remember { mutableStateMapOf<String, String>() }
    val transferReferences = remember { mutableStateMapOf<String, String>() }

    suspend fun refresh() {
        loading = true
        error = null
        when (val result = Api.getAuthed("/admin/finance/acquisition-withdrawals/payout-destinations", store)) {
            is ApiResult.Ok -> {
                val items = result.json.optJSONArray("items")
                destinations = buildList {
                    if (items != null) for (index in 0 until items.length()) {
                        val item = items.optJSONObject(index) ?: continue
                        add(FinancePayoutDestination(
                            id = item.optString("id"),
                            managerId = item.optString("manager_user_id"),
                            maskedSheba = item.optString("masked_sheba"),
                            holderName = item.optString("holder_name"),
                        ))
                    }
                }
            }
            is ApiResult.Fail -> error = result.message
        }
        when (val result = Api.getAuthed("/admin/finance/acquisition-withdrawals", store)) {
            is ApiResult.Ok -> {
                val items = result.json.optJSONArray("items")
                withdrawals = buildList {
                    if (items != null) for (index in 0 until items.length()) {
                        val item = items.optJSONObject(index) ?: continue
                        add(FinanceWithdrawal(
                            id = item.optString("id"),
                            managerId = item.optString("manager_user_id"),
                            amountIrr = item.optLong("amount_irr"),
                            status = item.optString("status"),
                            maskedSheba = item.optString("masked_sheba"),
                            rejectionReason = item.optString("rejection_reason").takeIf { it.isNotBlank() && it != "null" },
                        ))
                    }
                }
            }
            is ApiResult.Fail -> if (error == null) error = result.message
        }
        loading = false
    }

    LaunchedEffect(Unit) { refresh() }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(18.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text("مرکز تأییدهای مالی", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.ExtraBold)
        Text(
            "این بخش فقط برای نقش‌های دارای مجوز مالی نمایش داده می‌شود. تأیید شبا و تأیید هر برداشت جداگانه ثبت می‌شوند.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(onClick = { scope.launch { refresh() } }, enabled = !loading && busyId == null) { Text("به‌روزرسانی") }
            TextButton(onClick = { error = null }) { Text("پاک‌کردن پیام") }
        }
        if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }

        Text("شبای در انتظار تأیید (\${destinations.size})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        if (destinations.isEmpty() && !loading) {
            Text("شبای تأییدنشده‌ای در صف وجود ندارد.", color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        destinations.forEach { destination ->
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(16.dp),
                color = MaterialTheme.colorScheme.surface,
                tonalElevation = 1.dp,
            ) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(destination.holderName, fontWeight = FontWeight.Bold)
                    Text(destination.maskedSheba, style = MaterialTheme.typography.bodyMedium)
                    Text("شناسه مدیر جذب: \${destination.managerId}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Button(
                        onClick = {
                            scope.launch {
                                busyId = destination.id
                                when (val result = Api.postAuthed(
                                    "/admin/finance/acquisition-withdrawals/payout-destinations/\${destination.id}/verify",
                                    JSONObject(),
                                    store,
                                )) {
                                    is ApiResult.Ok -> refresh()
                                    is ApiResult.Fail -> error = result.message
                                }
                                busyId = null
                            }
                        },
                        enabled = busyId == null,
                        modifier = Modifier.fillMaxWidth(),
                    ) { Text(if (busyId == destination.id) "در حال ثبت..." else "تأیید شماره شبا") }
                }
            }
        }

        HorizontalDivider()
        Text("صف درخواست‌های برداشت (\${withdrawals.size})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        if (withdrawals.isEmpty() && !loading) {
            Text("درخواست قابل بررسی یا پرداختی در صف نیست.", color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        withdrawals.forEach { withdrawal ->
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(16.dp),
                color = MaterialTheme.colorScheme.surface,
                tonalElevation = 1.dp,
            ) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(7.dp)) {
                    Text(financeToman(withdrawal.amountIrr), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.ExtraBold)
                    Text(financeStatus(withdrawal.status), color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold)
                    Text("شبا: \${withdrawal.maskedSheba}")
                    Text("شناسه مدیر جذب: \${withdrawal.managerId}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    withdrawal.rejectionReason?.let { Text("علت رد: \$it", color = MaterialTheme.colorScheme.error) }

                    if (withdrawal.status == "submitted" || withdrawal.status == "under_review") {
                        OutlinedTextField(
                            value = rejectionReasons[withdrawal.id].orEmpty(),
                            onValueChange = { rejectionReasons[withdrawal.id] = it.take(500) },
                            label = { Text("علت رد (در صورت رد الزامی)") },
                            modifier = Modifier.fillMaxWidth(),
                            minLines = 2,
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                            Button(
                                onClick = {
                                    scope.launch {
                                        busyId = withdrawal.id
                                        val result = Api.postAuthed(
                                            "/admin/finance/acquisition-withdrawals/\${withdrawal.id}/review",
                                            JSONObject().put("decision", "approved"),
                                            store,
                                        )
                                        if (result is ApiResult.Fail) error = result.message else refresh()
                                        busyId = null
                                    }
                                },
                                enabled = busyId == null,
                                modifier = Modifier.weight(1f),
                            ) { Text("تأیید برداشت") }
                            OutlinedButton(
                                onClick = {
                                    scope.launch {
                                        busyId = withdrawal.id
                                        val reason = rejectionReasons[withdrawal.id].orEmpty().trim()
                                        val result = Api.postAuthed(
                                            "/admin/finance/acquisition-withdrawals/\${withdrawal.id}/review",
                                            JSONObject().put("decision", "rejected").put("reason", reason),
                                            store,
                                        )
                                        if (result is ApiResult.Fail) error = result.message else refresh()
                                        busyId = null
                                    }
                                },
                                enabled = busyId == null && !rejectionReasons[withdrawal.id].isNullOrBlank(),
                                modifier = Modifier.weight(1f),
                            ) { Text("رد درخواست") }
                        }
                    }

                    if (withdrawal.status == "approved" || withdrawal.status == "processing") {
                        OutlinedTextField(
                            value = transferReferences[withdrawal.id].orEmpty(),
                            onValueChange = { transferReferences[withdrawal.id] = it.take(160) },
                            label = { Text("شماره پیگیری حواله بانکی") },
                            modifier = Modifier.fillMaxWidth(),
                            singleLine = true,
                        )
                        Text(
                            "ثبت پرداخت باید توسط فردی غیر از درخواست‌دهنده و تأییدکننده انجام شود.",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Button(
                            onClick = {
                                scope.launch {
                                    busyId = withdrawal.id
                                    val result = Api.postAuthed(
                                        "/admin/finance/acquisition-withdrawals/\${withdrawal.id}/paid",
                                        JSONObject().put("transferReference", transferReferences[withdrawal.id].orEmpty().trim()),
                                        store,
                                    )
                                    if (result is ApiResult.Fail) error = result.message else refresh()
                                    busyId = null
                                }
                            },
                            enabled = busyId == null && !transferReferences[withdrawal.id].isNullOrBlank(),
                            modifier = Modifier.fillMaxWidth(),
                        ) { Text("ثبت واریز انجام‌شده") }
                    }
                }
            }
        }
    }
}
