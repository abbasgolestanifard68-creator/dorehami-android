package ir.dorehami.app.ui

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import ir.dorehami.app.data.SessionStore
import ir.dorehami.app.map.ForegroundLocationClient
import ir.dorehami.app.net.Api
import ir.dorehami.app.net.ApiResult
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.time.Instant

private data class NearbyMapUser(
    val userId: String,
    val username: String,
    val name: String,
    val latitude: Double,
    val longitude: Double,
    val distanceBand: String,
    val isOnline: Boolean,
)

private fun hasMapLocationPermission(context: Context): Boolean {
    val fine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
    val coarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
    return fine || coarse
}

private fun distanceBandLabel(value: String): String = when (value) {
    "under_1km" -> "کمتر از ۱ کیلومتر"
    "1_3km" -> "۱ تا ۳ کیلومتر"
    "3_10km" -> "۳ تا ۱۰ کیلومتر"
    "10_25km" -> "۱۰ تا ۲۵ کیلومتر"
    "25_50km" -> "۲۵ تا ۵۰ کیلومتر"
    "over_50km" -> "بیش از ۵۰ کیلومتر"
    else -> "در محدوده نقشه"
}

@Composable
fun MapScreen(store: SessionStore, onPurchaseAvailabilityChanged: (Boolean) -> Unit, onOpenSubscriptions: () -> Unit) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val scope = rememberCoroutineScope()
    var isForeground by remember { mutableStateOf(lifecycleOwner.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) }
    var statusLoaded by remember { mutableStateOf(false) }
    var sharingEnabled by remember { mutableStateOf(false) }
    var locationFresh by remember { mutableStateOf(false) }
    var mapAccessAllowed by remember { mutableStateOf(true) }
    var purchaseAvailable by remember { mutableStateOf(false) }
    var users by remember { mutableStateOf(emptyList<NearbyMapUser>()) }
    var onlineUsersCount by remember { mutableIntStateOf(0) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var showConsent by remember { mutableStateOf(false) }

    fun parseNearby(json: JSONObject): List<NearbyMapUser> {
        val array = json.optJSONArray("users") ?: return emptyList()
        return buildList {
            for (index in 0 until array.length()) {
                val item = array.optJSONObject(index) ?: continue
                add(
                    NearbyMapUser(
                        userId = item.optString("userId"),
                        username = item.optString("username"),
                        name = listOf(item.optString("firstName"), item.optString("lastName")).filter { it.isNotBlank() }.joinToString(" "),
                        latitude = item.optDouble("latitude"),
                        longitude = item.optDouble("longitude"),
                        distanceBand = item.optString("distanceBand"),
                        isOnline = item.optBoolean("isOnline", true),
                    ),
                )
            }
        }
    }

    suspend fun loadStatus() {
        when (val result = Api.getAuthed("/map/status", store)) {
            is ApiResult.Ok -> {
                sharingEnabled = result.json.optBoolean("locationSharingEnabled")
                locationFresh = result.json.optBoolean("locationFresh")
                onlineUsersCount = result.json.optInt("onlineUsersCount", 0).coerceAtLeast(0)
                mapAccessAllowed = result.json.optBoolean("mapAccessAllowed", true)
                purchaseAvailable = result.json.optBoolean("purchaseAvailable")
                onPurchaseAvailabilityChanged(purchaseAvailable)
                error = null
            }
            is ApiResult.Fail -> error = result.message
        }
        statusLoaded = true
    }

    suspend fun refreshLocation() {
        if (!hasMapLocationPermission(context)) {
            error = "برای اشتراک مکان باید اجازهٔ دسترسی هنگام استفاده از برنامه را بدهی."
            locationFresh = false
            return
        }
        val location: Location? = ForegroundLocationClient.current(context)
        if (location == null) {
            error = "مکان فعلی دریافت نشد؛ GPS یا خدمات مکان‌یابی گوشی را بررسی کن."
            locationFresh = false
            return
        }
        if (location.accuracy > 1000f) {
            error = "دقت مکان فعلی کافی نیست؛ لطفاً چند لحظه بعد دوباره تلاش کن."
            locationFresh = false
            return
        }
        val body = JSONObject()
            .put("latitude", location.latitude)
            .put("longitude", location.longitude)
            .put("accuracyMeters", location.accuracy.toDouble())
            .put("observedAt", Instant.ofEpochMilli(location.time).toString())
            .put("foreground", true)
        when (val result = Api.putAuthed("/map/location", body, store)) {
            is ApiResult.Ok -> {
                locationFresh = true
                when (val nearby = Api.getAuthed("/map/nearby", store)) {
                    is ApiResult.Ok -> {
                        users = parseNearby(nearby.json)
                        error = null
                    }
                    is ApiResult.Fail -> {
                        users = emptyList()
                        if (nearby.code == "MAP_SUBSCRIPTION_REQUIRED") {
                            mapAccessAllowed = false
                            locationFresh = false
                        }
                        error = nearby.message
                    }
                }
            }
            is ApiResult.Fail -> {
                locationFresh = false
                if (result.code == "MAP_SUBSCRIPTION_REQUIRED") mapAccessAllowed = false
                error = result.message
            }
        }
    }

    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions(),
    ) { permissions ->
        val granted = permissions[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
            permissions[Manifest.permission.ACCESS_COARSE_LOCATION] == true
        if (granted) {
            scope.launch {
                busy = true
                when (val result = Api.patchAuthed(
                    "/map/consent",
                    JSONObject().put("enabled", true).put("consentVersion", "1.0"),
                    store,
                )) {
                    is ApiResult.Ok -> {
                        sharingEnabled = true
                        error = null
                    }
                    is ApiResult.Fail -> error = result.message
                }
                busy = false
            }
        } else {
            error = "بدون اجازهٔ مکان‌یابی، حضور تو روی نقشه فعال نمی‌شود."
        }
    }

    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> isForeground = true
                Lifecycle.Event.ON_PAUSE -> isForeground = false
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
            isForeground = false
        }
    }

    LaunchedEffect(isForeground) {
        if (isForeground) {
            while (isActive) {
                loadStatus()
                delay(30_000)
            }
        }
    }

    LaunchedEffect(sharingEnabled, mapAccessAllowed) {
        if (sharingEnabled && !mapAccessAllowed) {
            Api.deleteAuthed("/map/location", store)
            locationFresh = false
            users = emptyList()
        }
    }

    LaunchedEffect(sharingEnabled, mapAccessAllowed, isForeground) {
        if (sharingEnabled && mapAccessAllowed && isForeground) {
            try {
                if (!hasMapLocationPermission(context)) {
                    locationFresh = false
                    error = "اجازهٔ مکان‌یابی این برنامه از تنظیمات گوشی برداشته شده است."
                    return@LaunchedEffect
                }
                while (isActive) {
                    refreshLocation()
                    delay(60_000)
                }
            } finally {
                // Hide presence even when the foreground coroutine is being cancelled.
                withContext(NonCancellable) { Api.deleteAuthed("/map/location", store) }
            }
        }
    }

    Column(
        Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 12.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("نقشهٔ دورهمی", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.ExtraBold)
                Text("افراد نزدیک در شعاع ۵۰ کیلومتر", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Surface(color = MaterialTheme.colorScheme.primaryContainer, shape = RoundedCornerShape(50)) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("●", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelSmall)
                        Spacer(Modifier.width(5.dp))
                        Text(
                            "$onlineUsersCount آنلاین در نقشه",
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.primary,
                        )
                    }
                }
                Surface(color = if (sharingEnabled && locationFresh) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceVariant, shape = RoundedCornerShape(50)) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            "●",
                            color = if (sharingEnabled && locationFresh) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                            style = MaterialTheme.typography.labelSmall,
                        )
                        Spacer(Modifier.width(5.dp))
                        Text(
                            if (sharingEnabled && locationFresh) "وضعیت تو: آنلاین" else "وضعیت تو: آفلاین",
                            style = MaterialTheme.typography.labelSmall,
                            color = if (sharingEnabled && locationFresh) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
        }
        Spacer(Modifier.height(12.dp))

        if (purchaseAvailable && !mapAccessAllowed) {
            Surface(color = MaterialTheme.colorScheme.errorContainer, shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(14.dp)) {
                    Text("برای استفاده از نقشه اشتراک فعال لازم است.", fontWeight = FontWeight.Bold)
                    Text("طرح‌های فعال و قیمت‌ها را از بخش اشتراک ببین.", style = MaterialTheme.typography.bodySmall)
                    TextButton(onClick = onOpenSubscriptions) { Text("مشاهدهٔ اشتراک نقشه") }
                }
            }
            Spacer(Modifier.height(10.dp))
        }

        Surface(
            color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f),
            shape = RoundedCornerShape(22.dp),
            modifier = Modifier.fillMaxWidth().height(190.dp),
        ) {
            Column(
                Modifier.fillMaxSize().padding(16.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                Text("📍", style = MaterialTheme.typography.displaySmall)
                Text("نمای نقشه در حال آماده‌سازی است", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                Text(
                    "اتصال SDK نشان پس از دریافت مجوز معتبر نقشه انجام می‌شود. اشتراک مکان فقط در حالت foreground فعال است.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }

        Spacer(Modifier.height(12.dp))
        if (!sharingEnabled) {
            Button(
                enabled = statusLoaded && !busy && mapAccessAllowed,
                onClick = { showConsent = true },
                modifier = Modifier.fillMaxWidth().height(50.dp),
            ) { Text(if (busy) "در حال آماده‌سازی…" else "فعال‌سازی مکان‌یابی با اجازهٔ من") }
        } else {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(
                    enabled = !busy && mapAccessAllowed,
                    onClick = {
                        if (!hasMapLocationPermission(context)) {
                            permissionLauncher.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION))
                        } else {
                            scope.launch { busy = true; refreshLocation(); busy = false }
                        }
                    },
                    modifier = Modifier.weight(1f).height(48.dp),
                ) { Text("به‌روزرسانی مکان") }
                OutlinedButton(
                    enabled = !busy,
                    onClick = {
                        scope.launch {
                            busy = true
                            when (val result = Api.patchAuthed("/map/consent", JSONObject().put("enabled", false), store)) {
                                is ApiResult.Ok -> {
                                    sharingEnabled = false
                                    locationFresh = false
                                    users = emptyList()
                                    error = null
                                }
                                is ApiResult.Fail -> error = result.message
                            }
                            busy = false
                        }
                    },
                    modifier = Modifier.weight(1f).height(48.dp),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.error),
                ) { Text("مخفی‌شدن فوری") }
            }
        }

        error?.let {
            Spacer(Modifier.height(8.dp))
            Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
        }

        Spacer(Modifier.height(14.dp))
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("افراد نزدیک", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            Spacer(Modifier.weight(1f))
            Text("تقریبی؛ نه موقعیت دقیق", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Spacer(Modifier.height(6.dp))
        if (!locationFresh || users.isEmpty()) {
            Text(
                if (locationFresh) "فعلاً کاربر فعالی در شعاع ۵۰ کیلومتر پیدا نشد." else "پس از فعال‌سازی و دریافت مکان تازه، افراد نزدیک نمایش داده می‌شوند.",
                modifier = Modifier.fillMaxWidth().padding(vertical = 18.dp),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                style = MaterialTheme.typography.bodyMedium,
            )
        } else {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth().weight(1f)) {
                items(users, key = { it.userId }) { user ->
                    Surface(color = MaterialTheme.colorScheme.surface, shape = RoundedCornerShape(14.dp), tonalElevation = 1.dp, modifier = Modifier.fillMaxWidth()) {
                        Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                            Surface(color = MaterialTheme.colorScheme.primaryContainer, shape = RoundedCornerShape(50)) {
                                Text("👤", modifier = Modifier.padding(10.dp))
                            }
                            Spacer(Modifier.width(10.dp))
                            Column(Modifier.weight(1f)) {
                                Text(user.name.ifBlank { user.username }, fontWeight = FontWeight.SemiBold)
                                Text("@${user.username}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Text("●", color = if (user.isOnline) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.labelSmall)
                                    Spacer(Modifier.width(4.dp))
                                    Text(if (user.isOnline) "آنلاین" else "آفلاین", style = MaterialTheme.typography.labelSmall)
                                }
                                Text(distanceBandLabel(user.distanceBand), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                            }
                        }
                    }
                }
            }
        }
    }

    if (showConsent) {
        AlertDialog(
            onDismissRequest = { showConsent = false },
            title = { Text("اجازهٔ نمایش مکان روی نقشه") },
            text = {
                Text("با فعال‌سازی، مکان تو فقط تا وقتی صفحهٔ نقشه باز و برنامه در پیش‌زمینه است ارسال می‌شود. اگر به‌روزرسانی متوقف شود، حضور تو حداکثر پس از ۲ دقیقه منقضی می‌شود. موقعیت دیگران دقیق نیست و با دقت تقریبی ۲۵۰ متر نمایش داده می‌شود. هر زمان بخواهی می‌توانی فوراً مخفی شوی.")
            },
            confirmButton = {
                TextButton(enabled = !busy, onClick = {
                    showConsent = false
                    permissionLauncher.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION))
                }) { Text("موافقم و ادامه بده") }
            },
            dismissButton = { TextButton(onClick = { showConsent = false }) { Text("انصراف") } },
        )
    }
}
