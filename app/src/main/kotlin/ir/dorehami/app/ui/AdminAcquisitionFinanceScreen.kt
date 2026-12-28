package ir.dorehami.app.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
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
    var policyCanManage by remember { mutableStateOf(false) }
    var policyWithdrawalsEnabled by remember { mutableStateOf(false) }
    var minimumToman by rememberSaveable { mutableStateOf("") }
    var maximumToman by rememberSaveable { mutableStateOf("") }
    var monthlyToman by rememberSaveable { mutableStateOf("") }
    var settlementHoldDays by rememberSaveable { mutableStateOf("") }
    var dailyLimitIrr by remember { mutableStateOf<Long?>(null) }
    var policyMessage by remember { mutableStateOf<String?>(null) }
    var activationPhrase by rememberSaveable { mutableStateOf("") }
    var bankProcedureConfirmed by rememberSaveable { mutableStateOf(false) }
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
        when (val result = Api.getAuthed("/admin/finance/acquisition-wallet-policy", store)) {
            is ApiResult.Ok -> {
                policyCanManage = true
                policyWithdrawalsEnabled = result.json.optBoolean("withdrawalsEnabled")
                minimumToman = if (result.json.isNull("minimumWithdrawalIrr")) "" else (result.json.optLong("minimumWithdrawalIrr") / 10).toString()
                maximumToman = if (result.json.isNull("maximumWithdrawalIrr")) "" else (result.json.optLong("maximumWithdrawalIrr") / 10).toString()
                monthlyToman = if (result.json.isNull("monthlyLimitIrr")) "" else (result.json.optLong("monthlyLimitIrr") / 10).toString()
                settlementHoldDays = if (result.json.isNull("settlementHoldDays")) "" else result.json.optInt("settlementHoldDays").toString()
                dailyLimitIrr = if (result.json.isNull("dailyLimitIrr")) null else result.json.optLong("dailyLimitIrr")
            }
            is ApiResult.Fail -> if (result.status == 403) policyCanManage = false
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

        if (policyCanManage) {
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(18.dp),
                color = MaterialTheme.colorScheme.secondaryContainer,
            ) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) {
                    Text("سیاست برداشت (مالک)", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    Text(
                        if (policyWithdrawalsEnabled) "وضعیت فعلی: برداشت فعال است" else "وضعیت فعلی: برداشت غیرفعال است",
                        color = MaterialTheme.colorScheme.primary,
                        fontWeight = FontWeight.SemiBold,
                    )
                    dailyLimitIrr?.let { Text("سقف ثابت روزانه هر مدیر: ${financeToman(it)}") }
                    OutlinedTextField(
                        value = minimumToman,
                        onValueChange = { minimumToman = it.filter(Char::isDigit).take(12) },
                        label = { Text("حداقل برداشت (تومان)") },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = maximumToman,
                        onValueChange = { maximumToman = it.filter(Char::isDigit).take(12) },
                        label = { Text("حداکثر هر برداشت (تومان)") },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = monthlyToman,
                        onValueChange = { monthlyToman = it.filter(Char::isDigit).take(12) },
                        label = { Text("سقف ماهانه (تومان)") },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = settlementHoldDays,
                        onValueChange = { settlementHoldDays = it.filter(Char::isDigit).take(2) },
                        label = { Text("دوره انتظار تسویه (روز)") },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Text(
                        "ذخیره این مقادیر برداشت را فعال نمی‌کند؛ فعال‌سازی برداشت مرحله‌ای جداگانه و با تأیید مالک انجام خواهد شد.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    policyMessage?.let { Text(it, color = MaterialTheme.colorScheme.primary) }
                    HorizontalDivider()
                    Text(
                        "کنترل فعال‌سازی برداشت",
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.Bold,
                    )
                    Text(
                        "فعال‌سازی فقط با تأیید صریح مالک انجام می‌شود. پیش از آن باید کلید رمزنگاری شبای بانکی در محیط سرور تنظیم و روش تطبیق دستی هویت صاحب حساب و شبا اجراپذیر باشد.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    if (!policyWithdrawalsEnabled) {
                        Row {
                            Checkbox(
                                checked = bankProcedureConfirmed,
                                onCheckedChange = { bankProcedureConfirmed = it },
                            )
                            Text(
                                "روش بررسی دستی شبا و تفکیک تأییدکننده از پرداخت‌کننده آماده است.",
                                modifier = Modifier.padding(top = 12.dp),
                                style = MaterialTheme.typography.bodySmall,
                            )
                        }
                        OutlinedTextField(
                            value = activationPhrase,
                            onValueChange = { activationPhrase = it.take(64) },
                            label = { Text("عبارت تأیید: ENABLE_DOREHAMI_WITHDRAWALS") },
                            modifier = Modifier.fillMaxWidth(),
                            singleLine = true,
                        )
                    } else {
                        OutlinedTextField(
                            value = activationPhrase,
                            onValueChange = { activationPhrase = it.take(64) },
                            label = { Text("برای توقف فوری بنویس: DISABLE_DOREHAMI_WITHDRAWALS") },
                            modifier = Modifier.fillMaxWidth(),
                            singleLine = true,
                        )
                    }
                    Button(
                        onClick = {
                            scope.launch {
                                val expected = if (policyWithdrawalsEnabled) "DISABLE_DOREHAMI_WITHDRAWALS" else "ENABLE_DOREHAMI_WITHDRAWALS"
                                if (activationPhrase != expected) {
                                    policyMessage = "عبارت تأیید دقیق نیست."
                                } else if (!policyWithdrawalsEnabled && !bankProcedureConfirmed) {
                                    policyMessage = "ابتدا تأیید کن که روش بررسی دستی شبا آماده است."
                                } else {
                                    busyId = "wallet-activation"
                                    val result = Api.putAuthed(
                                        "/admin/finance/acquisition-wallet-policy/withdrawals-state",
                                        JSONObject()
                                            .put("enabled", !policyWithdrawalsEnabled)
                                            .put("confirmationPhrase", activationPhrase)
                                            .put("bankVerificationProcedureConfirmed", bankProcedureConfirmed),
                                        store,
                                    )
                                    when (result) {
                                        is ApiResult.Ok -> {
                                            policyWithdrawalsEnabled = result.json.optBoolean("withdrawalsEnabled")
                                            activationPhrase = ""
                                            bankProcedureConfirmed = false
                                            policyMessage = if (policyWithdrawalsEnabled) {
                                                "برداشت با تأیید مالک فعال شد."
                                            } else {
                                                "برداشت متوقف شد."
                                            }
                                            refresh()
                                        }
                                        is ApiResult.Fail -> policyMessage = result.message
                                    }
                                    busyId = null
                                }
                            }
                        },
                        enabled = busyId == null && !loading &&
                            (policyWithdrawalsEnabled || bankProcedureConfirmed) &&
                            activationPhrase == if (policyWithdrawalsEnabled) "DISABLE_DOREHAMI_WITHDRAWALS" else "ENABLE_DOREHAMI_WITHDRAWALS",
                        modifier = Modifier.fillMaxWidth(),
                        colors = if (policyWithdrawalsEnabled) ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error) else ButtonDefaults.buttonColors(),
                    ) {
                        Text(if (policyWithdrawalsEnabled) "توقف فوری برداشت‌ها" else "فعال‌سازی برداشت با تأیید مالک")
                    }
                    Button(
                        onClick = {
                            scope.launch {
                                val min = minimumToman.toLongOrNull()
                                val max = maximumToman.toLongOrNull()
                                val monthly = monthlyToman.toLongOrNull()
                                val hold = settlementHoldDays.toIntOrNull()
                                if (min == null || max == null || monthly == null || hold == null) {
                                    policyMessage = "همه مقادیر را کامل و معتبر وارد کن."
                                } else {
                                    busyId = "wallet-policy"
                                    val result = Api.putAuthed(
                                        "/admin/finance/acquisition-wallet-policy",
                                        JSONObject()
                                            .put("minimumWithdrawalIrr", min * 10L)
                                            .put("maximumWithdrawalIrr", max * 10L)
                                            .put("monthlyLimitIrr", monthly * 10L)
                                            .put("settlementHoldDays", hold),
                                        store,
                                    )
                                    when (result) {
                                        is ApiResult.Ok -> {
                                            policyMessage = "سیاست ذخیره شد؛ وضعیت فعال‌بودن برداشت تغییر نکرد."
                                            refresh()
                                        }
                                        is ApiResult.Fail -> policyMessage = result.message
                                    }
                                    busyId = null
                                }
                            }
                        },
                        enabled = busyId == null && !loading,
                        modifier = Modifier.fillMaxWidth(),
                    ) { Text("ذخیره سیاست برداشت") }
                }
            }
        }

        Text("شبای در انتظار تأیید (${destinations.size})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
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
                    Text("شناسه مدیر جذب: ${destination.managerId}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Button(
                        onClick = {
                            scope.launch {
                                busyId = destination.id
                                when (val result = Api.postAuthed(
                                    "/admin/finance/acquisition-withdrawals/payout-destinations/${destination.id}/verify",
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
        Text("صف درخواست‌های برداشت (${withdrawals.size})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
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
                    Text("شبا: ${withdrawal.maskedSheba}")
                    Text("شناسه مدیر جذب: ${withdrawal.managerId}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    withdrawal.rejectionReason?.let { Text("علت رد: $it", color = MaterialTheme.colorScheme.error) }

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
                                            "/admin/finance/acquisition-withdrawals/${withdrawal.id}/review",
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
                                            "/admin/finance/acquisition-withdrawals/${withdrawal.id}/review",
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
                                        "/admin/finance/acquisition-withdrawals/${withdrawal.id}/paid",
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
