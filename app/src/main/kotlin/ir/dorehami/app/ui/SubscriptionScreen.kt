package ir.dorehami.app.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import ir.dorehami.app.data.SessionStore
import ir.dorehami.app.net.Api
import ir.dorehami.app.net.ApiResult
import java.text.NumberFormat
import java.util.Locale
import org.json.JSONObject

private data class MapSubscriptionPlan(
    val id: String,
    val durationMonths: Int,
    val priceIrr: Long,
)

private fun tomanLabel(priceIrr: Long): String {
    val formatter = NumberFormat.getNumberInstance(Locale("fa", "IR"))
    return formatter.format(priceIrr / 10) + " تومان"
}

@Composable
fun SubscriptionScreen(store: SessionStore) {
    var loading by remember { mutableStateOf(true) }
    var purchaseAvailable by remember { mutableStateOf(false) }
    var hasActiveSubscription by remember { mutableStateOf(false) }
    var plans by remember { mutableStateOf(emptyList<MapSubscriptionPlan>()) }
    var error by remember { mutableStateOf<String?>(null) }
    var showPaymentInfo by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        when (val availability = Api.getAuthed("/subscriptions/availability", store)) {
            is ApiResult.Ok -> {
                purchaseAvailable = availability.json.optBoolean("purchaseAvailable")
                hasActiveSubscription = availability.json.optBoolean("hasActiveSubscription")
            }
            is ApiResult.Fail -> error = availability.message
        }
        when (val response = Api.getAuthed("/subscriptions/plans", store)) {
            is ApiResult.Ok -> {
                val items = response.json.optJSONArray("items")
                plans = buildList {
                    if (items != null) {
                        for (index in 0 until items.length()) {
                            val item: JSONObject = items.optJSONObject(index) ?: continue
                            add(
                                MapSubscriptionPlan(
                                    id = item.optString("id"),
                                    durationMonths = item.optInt("durationMonths"),
                                    priceIrr = item.optLong("priceIrr"),
                                ),
                            )
                        }
                    }
                }
            }
            is ApiResult.Fail -> error = response.message
        }
        loading = false
    }

    Column(Modifier.fillMaxSize().padding(20.dp)) {
        Text("اشتراک نقشه", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.ExtraBold)
        Spacer(Modifier.height(6.dp))
        Text("مدیریت دسترسی به نقشهٔ نزدیکان", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.height(18.dp))

        if (hasActiveSubscription) {
            Surface(color = MaterialTheme.colorScheme.primaryContainer, shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth()) {
                Text("اشتراک نقشه برای حساب شما فعال است.", modifier = Modifier.padding(14.dp), color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold)
            }
            Spacer(Modifier.height(12.dp))
        }

        when {
            loading -> CircularProgressIndicator()
            !purchaseAvailable -> Text("خرید اشتراک هنوز برای حساب شما فعال نشده است.", color = MaterialTheme.colorScheme.onSurfaceVariant)
            plans.isEmpty() -> Text("در حال حاضر طرح قابل خریدی فعال نیست.", color = MaterialTheme.colorScheme.onSurfaceVariant)
            else -> {
                plans.forEach { plan ->
                    Surface(color = MaterialTheme.colorScheme.surface, tonalElevation = 2.dp, shape = RoundedCornerShape(18.dp), modifier = Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(18.dp)) {
                            Text(
                                if (plan.durationMonths == 3) "اشتراک سه‌ماهه" else "اشتراک ${plan.durationMonths} ماهه",
                                style = MaterialTheme.typography.titleLarge,
                                fontWeight = FontWeight.Bold,
                            )
                            Spacer(Modifier.height(6.dp))
                            Text(tomanLabel(plan.priceIrr), style = MaterialTheme.typography.headlineSmall, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.ExtraBold)
                            Spacer(Modifier.height(12.dp))
                            Button(onClick = { showPaymentInfo = true }, modifier = Modifier.fillMaxWidth()) {
                                Text("ادامه خرید")
                            }
                        }
                    }
                    Spacer(Modifier.height(10.dp))
                }
            }
        }

        error?.let {
            Spacer(Modifier.height(8.dp))
            Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
        }
        Spacer(Modifier.height(12.dp))
        Text(
            "تمدید خودکار به‌صورت پیش‌فرض فعال نیست. هر تمدید فقط با تأیید جداگانهٔ کاربر انجام می‌شود.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Text(
            "طرح شش‌ماهه پس از تعیین و تأیید قیمت توسط مالک فعال و در این صفحه نمایش داده می‌شود.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }

    if (showPaymentInfo) {
        AlertDialog(
            onDismissRequest = { showPaymentInfo = false },
            title = { Text("درگاه پرداخت هنوز متصل نیست") },
            text = { Text("طرح و قیمت از سرور دریافت شده‌اند، اما درگاه پرداخت هنوز توسط مالک انتخاب و راه‌اندازی نشده است. در نتیجه هیچ سفارش، پرداخت یا برداشت وجهی انجام نشد.") },
            confirmButton = { TextButton(onClick = { showPaymentInfo = false }) { Text("متوجه شدم") } },
        )
    }
}
