package ir.dorehami.app.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import ir.dorehami.app.data.SessionStore
import ir.dorehami.app.data.PendingWalletWithdrawalRequest
import ir.dorehami.app.net.Api
import ir.dorehami.app.net.ApiResult
import java.text.NumberFormat
import java.util.Locale
import java.util.UUID
import kotlinx.coroutines.launch
import org.json.JSONObject

private data class WalletDestination(
    val id: String,
    val maskedSheba: String,
    val holderName: String,
    val verified: Boolean,
    val isDefault: Boolean,
)

private data class WalletReferralLink(
    val id: String,
    val code: String,
    val label: String?,
)

private data class WalletWithdrawal(
    val id: String,
    val amountIrr: Long,
    val status: String,
    val maskedSheba: String,
    val transferReference: String?,
    val rejectionReason: String?,
)

private fun walletToman(valueIrr: Long): String =
    NumberFormat.getNumberInstance(Locale("fa", "IR")).format(valueIrr / 10) + " تومان"

private fun walletStatus(value: String): String = when (value) {
    "submitted" -> "ثبت شد؛ در انتظار بررسی"
    "under_review" -> "در حال بررسی مالی"
    "approved" -> "تأیید شد؛ در انتظار واریز"
    "processing" -> "در حال انجام واریز"
    "paid" -> "واریز شد"
    "rejected" -> "رد شد"
    "cancelled" -> "لغو شد"
    "failed" -> "واریز ناموفق"
    else -> value
}

@Composable
fun AcquisitionWalletScreen(store: SessionStore) {
    val scope = rememberCoroutineScope()
    var loading by remember { mutableStateOf(true) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var availableIrr by remember { mutableLongStateOf(0L) }
    var recoveryDueIrr by remember { mutableLongStateOf(0L) }
    var pendingIrr by remember { mutableLongStateOf(0L) }
    var reservedIrr by remember { mutableLongStateOf(0L) }
    var paidIrr by remember { mutableLongStateOf(0L) }
    var grossIrr by remember { mutableLongStateOf(0L) }
    var withholdingIrr by remember { mutableLongStateOf(0L) }
    var withdrawalsEnabled by remember { mutableStateOf(false) }
    var minimumIrr by remember { mutableStateOf<Long?>(null) }
    var dailyLimitIrr by remember { mutableStateOf<Long?>(null) }
    var destinations by remember { mutableStateOf(emptyList<WalletDestination>()) }
    var withdrawals by remember { mutableStateOf(emptyList<WalletWithdrawal>()) }
    var referralLinks by remember { mutableStateOf(emptyList<WalletReferralLink>()) }
    val clipboard = LocalClipboardManager.current
    var sheba by rememberSaveable { mutableStateOf("") }
    var holderName by rememberSaveable { mutableStateOf("") }
    val accountUsername = store.accountUsername.orEmpty()
    val restoredPendingWithdrawal = remember(store) {
        store.loadPendingWalletWithdrawal(accountUsername)
    }
    var amountToman by rememberSaveable {
        mutableStateOf(restoredPendingWithdrawal?.let { (it.amountIrr / 10L).toString() } ?: "")
    }
    var selectedDestinationId by rememberSaveable {
        mutableStateOf<String?>(restoredPendingWithdrawal?.destinationId)
    }
    var pendingWithdrawal by remember(store) {
        mutableStateOf(restoredPendingWithdrawal)
    }

    suspend fun refresh() {
        loading = true
        error = null
        when (val response = Api.getAuthed("/acquisition-wallet/me", store)) {
            is ApiResult.Ok -> {
                val json = response.json
                availableIrr = json.optLong("availableIrr")
                recoveryDueIrr = json.optLong("recoveryDueIrr").coerceAtLeast(0L)
                pendingIrr = json.optLong("pendingIrr")
                reservedIrr = json.optLong("reservedIrr")
                paidIrr = json.optLong("paidIrr")
                grossIrr = json.optLong("grossCommissionIrr")
                withholdingIrr = json.optLong("withholdingIrr")
                withdrawalsEnabled = json.optBoolean("withdrawalsEnabled")
                minimumIrr = if (json.isNull("minimumWithdrawalIrr")) null else json.optLong("minimumWithdrawalIrr")
                dailyLimitIrr = if (json.isNull("dailyLimitIrr")) null else json.optLong("dailyLimitIrr")
            }
            is ApiResult.Fail -> error = response.message
        }
        when (val response = Api.getAuthed("/acquisition-wallet/links", store)) {
            is ApiResult.Ok -> {
                val items = response.json.optJSONArray("items")
                referralLinks = buildList {
                    if (items != null) for (i in 0 until items.length()) {
                        val item = items.optJSONObject(i) ?: continue
                        if (item.optString("status") == "active") add(WalletReferralLink(
                            id = item.optString("id"),
                            code = item.optString("code"),
                            label = item.optString("label").takeIf { it.isNotBlank() && it != "null" },
                        ))
                    }
                }
            }
            is ApiResult.Fail -> if (response.status != 403 && error == null) error = response.message
        }
        when (val response = Api.getAuthed("/acquisition-wallet/payout-destinations", store)) {
            is ApiResult.Ok -> {
                val items = response.json.optJSONArray("items")
                destinations = buildList {
                    if (items != null) for (i in 0 until items.length()) {
                        val item = items.optJSONObject(i) ?: continue
                        add(WalletDestination(
                            id = item.optString("id"),
                            maskedSheba = item.optString("masked_sheba"),
                            holderName = item.optString("holder_name"),
                            verified = item.optBoolean("is_verified"),
                            isDefault = item.optBoolean("is_default"),
                        ))
                    }
                }
                if (selectedDestinationId == null) {
                    selectedDestinationId = destinations.firstOrNull { it.verified && it.isDefault }?.id
                        ?: destinations.firstOrNull { it.verified }?.id
                }
            }
            is ApiResult.Fail -> if (error == null) error = response.message
        }
        when (val response = Api.getAuthed("/acquisition-wallet/withdrawals", store)) {
            is ApiResult.Ok -> {
                val items = response.json.optJSONArray("items")
                withdrawals = buildList {
                    if (items != null) for (i in 0 until items.length()) {
                        val item = items.optJSONObject(i) ?: continue
                        add(WalletWithdrawal(
                            id = item.optString("id"),
                            amountIrr = item.optLong("amount_irr"),
                            status = item.optString("status"),
                            maskedSheba = item.optString("masked_sheba"),
                            transferReference = item.optString("bank_transfer_reference").takeIf { it.isNotBlank() && it != "null" },
                            rejectionReason = item.optString("rejection_reason").takeIf { it.isNotBlank() && it != "null" },
                        ))
                    }
                }
            }
            is ApiResult.Fail -> if (error == null) error = response.message
        }
        loading = false
    }

    LaunchedEffect(Unit) { refresh() }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(18.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text("کیف پول مدیر جذب", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.ExtraBold)
        Text("درآمد قطعی، مبالغ در انتظار تسویه و وضعیت برداشت‌ها", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)

        if (loading) {
            LinearProgressIndicator(Modifier.fillMaxWidth())
        } else {
            Surface(color = MaterialTheme.colorScheme.primaryContainer, shape = RoundedCornerShape(18.dp), modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(18.dp)) {
                    Text("موجودی قابل برداشت", color = MaterialTheme.colorScheme.onPrimaryContainer)
                    Spacer(Modifier.height(5.dp))
                    Text(walletToman(availableIrr), style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.ExtraBold, color = MaterialTheme.colorScheme.primary)
                    Text("مبالغ به تومان نمایش داده شده‌اند؛ محاسبات مالی سرور بر پایه ریال است.", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onPrimaryContainer)
                }
            }
            if (recoveryDueIrr > 0L) {
                Surface(
                    color = MaterialTheme.colorScheme.errorContainer,
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("مانده قابل بازیافت از کمیسیون‌های برگشتی", fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onErrorContainer)
                        Text(walletToman(recoveryDueIrr), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.ExtraBold, color = MaterialTheme.colorScheme.onErrorContainer)
                        Text("تا تسویه این مانده، امکان ثبت برداشت جدید وجود ندارد.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onErrorContainer)
                    }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                WalletMetric("در انتظار تسویه", pendingIrr, Modifier.weight(1f))
                WalletMetric("رزروشده", reservedIrr, Modifier.weight(1f))
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                WalletMetric("واریزشده", paidIrr, Modifier.weight(1f))
                WalletMetric("سهم ناخالص", grossIrr, Modifier.weight(1f))
            }
            WalletMetric("کسر ۱۰٪ از سهم مدیر", withholdingIrr, Modifier.fillMaxWidth())

            HorizontalDivider()
            Text("لینک‌های اختصاصی جذب", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            Text(
                "این کدها به‌صورت ثابت به مدیر جذب اختصاص دارند. لینک سفارشی فعلی برای بازکردن اپ نصب‌شده است؛ لینک وب نصب و App Link پس از تعیین دامنه نهایی تکمیل می‌شود.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            if (referralLinks.isEmpty()) {
                Text("هنوز لینکی برای این حساب ساخته نشده است.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            } else {
                referralLinks.forEach { link ->
                    val deepLink = "dorehami://ref/${link.code}"
                    Surface(
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(14.dp),
                        tonalElevation = 1.dp,
                    ) {
                        Column(Modifier.padding(13.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                            Text(link.label ?: "لینک جذب", fontWeight = FontWeight.SemiBold)
                            Text("کد: ${link.code}", style = MaterialTheme.typography.labelMedium)
                            Text(deepLink, style = MaterialTheme.typography.bodySmall)
                            TextButton(onClick = { clipboard.setText(AnnotatedString(deepLink)) }) {
                                Text("کپی لینک")
                            }
                        }
                    }
                }
            }

            HorizontalDivider()
            Text("شماره شبای بانکی", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            destinations.forEach { destination ->
                Surface(
                    color = if (selectedDestinationId == destination.id) MaterialTheme.colorScheme.secondaryContainer else MaterialTheme.colorScheme.surface,
                    shape = RoundedCornerShape(14.dp),
                    tonalElevation = 1.dp,
                    modifier = Modifier.fillMaxWidth().clickable(enabled = destination.verified && pendingWithdrawal == null) { selectedDestinationId = destination.id },
                ) {
                    Column(Modifier.padding(13.dp)) {
                        Text(destination.holderName, fontWeight = FontWeight.SemiBold)
                        Text(destination.maskedSheba, style = MaterialTheme.typography.bodySmall)
                        Text(if (destination.verified) "تأییدشده" else "در انتظار تأیید مالی", style = MaterialTheme.typography.labelSmall, color = if (destination.verified) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
            OutlinedTextField(value = holderName, onValueChange = { holderName = it }, modifier = Modifier.fillMaxWidth(), label = { Text("نام صاحب حساب") }, singleLine = true)
            OutlinedTextField(
                value = sheba,
                onValueChange = { sheba = it.filterNot(Char::isWhitespace).uppercase().take(28) },
                modifier = Modifier.fillMaxWidth(),
                label = { Text("شماره شبا (IR...)") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii),
            )
            OutlinedButton(
                onClick = {
                    scope.launch {
                        busy = true
                        val result = Api.postAuthed("/acquisition-wallet/payout-destinations", JSONObject().put("sheba", sheba).put("holderName", holderName), store)
                        if (result is ApiResult.Fail) error = result.message
                        else { sheba = ""; holderName = ""; refresh() }
                        busy = false
                    }
                },
                enabled = !busy && sheba.isNotBlank() && holderName.isNotBlank(),
                modifier = Modifier.fillMaxWidth(),
            ) { Text("ثبت شماره شبا") }

            HorizontalDivider()
            Text("درخواست برداشت", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            OutlinedTextField(
                value = amountToman,
                onValueChange = { amountToman = it.filter(Char::isDigit).take(12) },
                enabled = pendingWithdrawal == null,
                modifier = Modifier.fillMaxWidth(),
                label = { Text("مبلغ برداشت به تومان") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                singleLine = true,
            )
            if (!withdrawalsEnabled) {
                Text("ثبت برداشت هنوز توسط مالک فعال نشده است. تا تعیین سقف‌ها و دوره انتظار، امکان ثبت درخواست وجود ندارد.", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
            }
            minimumIrr?.let { Text("حداقل برداشت: ${walletToman(it)}", style = MaterialTheme.typography.labelSmall) }
            dailyLimitIrr?.let { Text("سقف مجموع برداشت روزانه: ${walletToman(it)}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary) }
            Button(
                onClick = {
                    val toman = amountToman.toLongOrNull() ?: 0L
                    val amountIrr = toman * 10L
                    val destinationId = selectedDestinationId.orEmpty()
                    scope.launch {
                        busy = true
                        val request: PendingWalletWithdrawalRequest
                        val existingPending = pendingWithdrawal
                        if (existingPending != null) {
                            request = existingPending
                        } else {
                            val created = PendingWalletWithdrawalRequest(
                                idempotencyKey = UUID.randomUUID().toString().replace("-", ""),
                                amountIrr = amountIrr,
                                destinationId = destinationId,
                            )
                            if (!store.savePendingWalletWithdrawal(created, accountUsername)) {
                                error = "ذخیره امن درخواست ناموفق بود؛ دوباره تلاش کنید."
                                busy = false
                                return@launch
                            }
                            pendingWithdrawal = created
                            request = created
                        }
                        val result = Api.postAuthedWithHeaders(
                            "/acquisition-wallet/withdrawals",
                            JSONObject().put("amountIrr", request.amountIrr).put("payoutDestinationId", request.destinationId),
                            store,
                            mapOf("Idempotency-Key" to request.idempotencyKey),
                        )
                        if (result is ApiResult.Fail) {
                            error = result.message
                            if (result.status in 400..499) {
                                store.clearPendingWalletWithdrawal(accountUsername)
                                pendingWithdrawal = null
                            }
                        } else {
                            store.clearPendingWalletWithdrawal(accountUsername)
                            pendingWithdrawal = null
                            amountToman = ""
                            refresh()
                        }
                        busy = false
                    }
                },
                enabled = !busy && withdrawalsEnabled && availableIrr > 0 && selectedDestinationId != null && amountToman.toLongOrNull()?.let { it > 0 && it <= Long.MAX_VALUE / 10 } == true,
                modifier = Modifier.fillMaxWidth(),
            ) { Text(if (busy) "لطفاً صبر کنید..." else "ثبت درخواست برداشت") }

            HorizontalDivider()
            Text("سوابق برداشت", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            if (withdrawals.isEmpty()) {
                Text("هنوز درخواستی ثبت نشده است.", color = MaterialTheme.colorScheme.onSurfaceVariant)
            } else {
                withdrawals.forEach { withdrawal ->
                    Surface(color = MaterialTheme.colorScheme.surface, shape = RoundedCornerShape(14.dp), tonalElevation = 1.dp, modifier = Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(13.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(walletToman(withdrawal.amountIrr), fontWeight = FontWeight.Bold)
                            Text(walletStatus(withdrawal.status), color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall)
                            Text(withdrawal.maskedSheba, style = MaterialTheme.typography.labelSmall)
                            withdrawal.transferReference?.let { Text("شناسه واریز: $it", style = MaterialTheme.typography.labelSmall) }
                            withdrawal.rejectionReason?.let { Text("علت رد: $it", color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.labelSmall) }
                            if (withdrawal.status == "submitted") {
                                TextButton(
                                    onClick = {
                                        scope.launch {
                                            busy = true
                                            val result = Api.postAuthed("/acquisition-wallet/withdrawals/${withdrawal.id}/cancel", JSONObject(), store)
                                            if (result is ApiResult.Fail) error = result.message else refresh()
                                            busy = false
                                        }
                                    },
                                    enabled = !busy,
                                ) { Text("لغو درخواست") }
                            }
                        }
                    }
                }
            }
        }
        error?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
        TextButton(onClick = { scope.launch { refresh() } }, enabled = !busy) { Text("به‌روزرسانی اطلاعات") }
    }
}

@Composable
private fun WalletMetric(label: String, amountIrr: Long, modifier: Modifier = Modifier) {
    Surface(color = MaterialTheme.colorScheme.surface, shape = RoundedCornerShape(14.dp), tonalElevation = 1.dp, modifier = modifier) {
        Column(Modifier.padding(13.dp)) {
            Text(label, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.height(4.dp))
            Text(walletToman(amountIrr), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        }
    }
}
