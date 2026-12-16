package ir.dorehami.app.map

import android.content.Context
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Looper
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.coroutines.resume

/**
 * One-shot foreground location only. No listener survives the request and no background service is used.
 * Call only after the user has accepted the in-app consent and Android runtime permission.
 */
object ForegroundLocationClient {
    suspend fun current(context: Context): Location? = withTimeoutOrNull(15_000) {
        suspendCancellableCoroutine { continuation ->
            val manager = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
            val providers = listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)
                .filter { candidate ->
                    try { manager.isProviderEnabled(candidate) } catch (_: Exception) { false }
                }

            if (providers.isEmpty()) {
                continuation.resume(null)
                return@suspendCancellableCoroutine
            }

            val listener = object : LocationListener {
                override fun onLocationChanged(location: Location) {
                    if (continuation.isActive) continuation.resume(location)
                    manager.removeUpdates(this)
                }

                @Deprecated("Deprecated by Android; retained for API 26 compatibility.")
                override fun onStatusChanged(provider: String?, status: Int, extras: android.os.Bundle?) = Unit
                override fun onProviderEnabled(provider: String) = Unit
                override fun onProviderDisabled(provider: String) = Unit
            }

            continuation.invokeOnCancellation { manager.removeUpdates(listener) }
            var requested = 0
            providers.forEach { provider ->
                try {
                    manager.requestSingleUpdate(provider, listener, Looper.getMainLooper())
                    requested++
                } catch (_: SecurityException) {
                    Unit
                } catch (_: IllegalArgumentException) {
                    Unit
                }
            }
            if (requested == 0 && continuation.isActive) continuation.resume(null)
        }
    }
}
