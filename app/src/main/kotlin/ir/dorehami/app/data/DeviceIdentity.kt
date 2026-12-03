package ir.dorehami.app.data

import android.content.Context
import java.util.UUID

/** شناسهٔ تصادفی نصب اپ (نه شناسهٔ سخت‌افزار گوشی)؛ با حذف اپ پاک می‌شود. برای نشست تک‌دستگاهی لازم است. */
object DeviceIdentity {
    fun installationId(context: Context): String {
        val prefs = context.getSharedPreferences("device_identity", Context.MODE_PRIVATE)
        val existing = prefs.getString("installation_id", null)
        if (!existing.isNullOrBlank()) return existing
        val generated = UUID.randomUUID().toString()
        prefs.edit().putString("installation_id", generated).apply()
        return generated
    }
}
