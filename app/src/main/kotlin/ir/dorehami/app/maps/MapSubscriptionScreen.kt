package ir.dorehami.app.maps

import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import ir.dorehami.app.data.SessionStore
import java.util.UUID
import kotlinx.coroutines.launch

@Composable
fun MapSubscriptionScreen(store: SessionStore) {
    val repository = remember(store) { MapSubscriptionRepository(store) }
    val scope = rememberCoroutineScope()

    var access by remember { mutableStateOf<MapSubscriptionAccess?>(null) }
    var plans by remember { mutableStateOf<List<MapSubscriptionPlan>>(emptyList()) }
    var selectedDuration by rememberSaveable { mutableStateOf(3) }
    var loading by remember { mutableStateOf(true) }
    var checkoutLoading by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var infoMessage by remember { mutableStateOf<String?>(null) }
    var checkoutKey by rememberSaveable { mutableStateOf<String?>(null) }

    suspend fun load() {
        loading = true
        errorMessage = null
        when (val result = repository.myAccess()) {
            is MapRepositoryResult.Success -> access = result.value
            is MapRepositoryResult.Failure -> errorMessage = result.error.message
        }
        when (val result = repository.availablePlans()) {
            is MapRepositoryResult.Success -> {
                plans = result.value
                if (plans.none { it.durationMonths == selectedDuration } && plans.isNotEmpty()) {
                    selectedDuration = plans.first().durationMonths
                }
            }
            is MapRepositoryResult.Failure -> if (errorMessage == null) errorMessage = result.error.message
        }
        loading = false
    }

    LaunchedEffect(repository) { load() }

    Box(
        modifier = Modifier.fillMaxSize(),
        contentAlignment = Alignment.TopCenter,
    ) {
    Column(
        modifier = Modifier.widthIn(max = 680.dp).fillMaxWidth()
            .verticalScroll(rememberScrollState()).padding(18.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(22.dp),
            color = MaterialTheme.colorScheme.primaryContainer,
        ) {
            Column(Modifier.padding(horizontal = 18.dp, vertical = 20.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("اشتراک نقشه", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.ExtraBold, color = MaterialTheme.colorScheme.onPrimaryContainer)
                Text(
                    "دسترسی امن و زمان‌دار به امکانات نقشه دورهمی",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onPrimaryContainer,
                )
                Text(
                    "فعال‌سازی فقط پس از تأیید سرور انجام می‌شود.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onPrimaryContainer,
                )
            }
        }

        Card(
            modifier = Modifier.fillMaxWidth().border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(20.dp)),
            shape = RoundedCornerShape(20.dp),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        ) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("وضعیت دسترسی", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                when {
                    loading -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        CircularProgressIndicator()
                        Text("در حال بررسی از سرور…")
                    }
                    access?.hasAccess == true -> {
                        Text("اشتراک شما فعال است.", color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Bold)
                        access?.durationMonths?.let { Text("مدت اشتراک: $it ماه") }
                        access?.expiresAt?.let { Text("تاریخ پایان: $it", style = MaterialTheme.typography.bodySmall) }
                    }
                    else -> Text("در حال حاضر اشتراک فعالی برای حساب شما ثبت نشده است.")
                }
                access?.checkedAt?.let {
                    Text("آخرین بررسی سرور: $it", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                OutlinedButton(
                    onClick = { scope.launch { load() } },
                    enabled = !loading && !checkoutLoading,
                ) { Text("به‌روزرسانی وضعیت") }
            }
        }

        Card(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(20.dp),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        ) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("طرح‌های قابل خرید", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                when {
                    loading -> Text("در حال دریافت طرح‌های فعال…")
                    plans.isEmpty() -> Text(
                        "فعلاً طرح اشتراک فعالی برای خرید ارائه نشده است.",
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    else -> {
                        plans.forEach { plan ->
                            Surface(
                                modifier = Modifier.fillMaxWidth(),
                                shape = RoundedCornerShape(16.dp),
                                color = if (selectedDuration == plan.durationMonths) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.42f),
                                border = androidx.compose.foundation.BorderStroke(
                                    1.dp,
                                    if (selectedDuration == plan.durationMonths) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline,
                                ),
                            ) {
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                RadioButton(
                                    selected = selectedDuration == plan.durationMonths,
                                    onClick = { selectedDuration = plan.durationMonths; checkoutKey = null },
                                )
                                Column(Modifier.weight(1f).padding(vertical = 8.dp)) {
                                    Text("${plan.durationMonths} ماهه", fontWeight = FontWeight.SemiBold)
                                    Text(
                                        MapMoneyFormatter.rialToToman(plan.amountRial),
                                        color = MaterialTheme.colorScheme.primary,
                                    )
                                    if (plan.vatRial > 0L) {
                                        Text(
                                            "شامل مالیات بر ارزش افزوده: ${MapMoneyFormatter.rialToToman(plan.vatRial)}",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    }
                                }
                            }
                            }
                        }
                        Text(
                            "مبلغ و مالیات از تنظیمات سرور خوانده می‌شوند؛ پرداخت تا زمان فعال‌سازی درگاه فقط آزمایشی است.",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Button(
                            modifier = Modifier.fillMaxWidth(),
                            onClick = {
                                scope.launch {
                                    checkoutLoading = true
                                    infoMessage = null
                                    errorMessage = null
                                    val key = checkoutKey ?: UUID.randomUUID().toString().also { checkoutKey = it }
                                    when (val result = repository.createCheckout(selectedDuration, key)) {
                                        is MapRepositoryResult.Success -> {
                                            checkoutKey = null
                                            infoMessage = when (result.value.status) {
                                                "already_paid" -> "این سفارش قبلاً پرداخت و ثبت شده است."
                                                "pending" -> if (result.value.sandbox) {
                                                    "سفارش آزمایشی ${result.value.orderNumber.orEmpty()} ایجاد شد؛ هیچ وجه واقعی دریافت نشده است."
                                                } else {
                                                    "درخواست خرید ثبت شد."
                                                }
                                                else -> "پاسخ خرید دریافت شد: ${result.value.status}"
                                            }
                                            load()
                                        }
                                        is MapRepositoryResult.Failure -> {
                                            errorMessage = when (result.error.code) {
                                                "PAYMENT_PROVIDER_NOT_ENABLED" -> "درگاه پرداخت هنوز توسط مدیریت فعال نشده است."
                                                "MAP_SUBSCRIPTION_PLAN_UNAVAILABLE" -> "این طرح در حال حاضر قابل خرید نیست."
                                                "network" -> "اتصال به سرور برقرار نشد؛ می‌توانید همین درخواست را دوباره امتحان کنید."
                                                else -> result.error.message
                                            }
                                            if (result.error.code != "network") checkoutKey = null
                                        }
                                    }
                                    checkoutLoading = false
                                }
                            },
                            enabled = !loading && !checkoutLoading && plans.isNotEmpty() && access?.hasAccess != true,
                        ) {
                            Text(if (checkoutLoading) "در حال ثبت سفارش…" else "درخواست خرید اشتراک")
                        }
                    }
                }
            }
        }

        errorMessage?.let {
            Surface(
                color = MaterialTheme.colorScheme.errorContainer,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth(),
            ) { Text(it, modifier = Modifier.padding(12.dp), color = MaterialTheme.colorScheme.onErrorContainer) }
        }
        infoMessage?.let {
            Surface(
                color = MaterialTheme.colorScheme.secondaryContainer,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth(),
            ) { Text(it, modifier = Modifier.padding(12.dp), color = MaterialTheme.colorScheme.onSecondaryContainer) }
        }
        Spacer(Modifier.height(4.dp))
        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(14.dp),
            color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f),
        ) {
            Text(
                "مکان‌یابی فقط هنگام استفاده از نقشه و پس از اجازهٔ صریح سیستم‌عامل انجام می‌شود؛ مکان‌یابی پس‌زمینه در این بخش فعال نیست.",
                modifier = Modifier.padding(14.dp),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
    }
}
