package ir.dorehami.app.data

import android.content.Context
import java.util.UUID
import java.security.SecureRandom
import android.util.Base64
import org.json.JSONObject
import kotlinx.coroutines.flow.MutableStateFlow

/** ذخیرهٔ نشست در حافظهٔ خصوصی اپ؛ توکن‌ها با کلید Keystore رمزنگاری می‌شوند. */
class SessionStore(context: Context) {
    private val p = context.getSharedPreferences("session", Context.MODE_PRIVATE)
    private val crypto = TokenCrypto()
    private val refreshReplayLock = Any()
    val sessionExpired = MutableStateFlow(false)

    init {
        if (p.contains("at") || p.contains("rt")) p.edit().remove("at").remove("rt").remove("refresh_pending").commit()
    }

    private fun put(k: String, v: String?) {
        val enc = v?.let { crypto.encrypt(it) }
        p.edit().apply { if (enc == null) remove(k) else putString(k, enc) }.apply()
    }

    var accessToken: String?
        get() = p.getString("at2", null)?.let { crypto.decrypt(it) }
        private set(v) { put("at2", v) }
    var refreshToken: String?
        get() = p.getString("rt2", null)?.let { crypto.decrypt(it) }
        private set(v) { put("rt2", v) }
    var displayName: String?
        get() = p.getString("name", null)
        private set(v) { p.edit().putString("name", v).apply() }

    var accountUsername: String?
        get() = p.getString("account_username", null)
        private set(value) { p.edit().putString("account_username", value).apply() }

    val installationId: String
        get() = p.getString("installation_id", null) ?: UUID.randomUUID().toString().also {
            p.edit().putString("installation_id", it).apply()
        }

    val loggedIn get() = refreshToken != null

    fun save(access: String, refresh: String, name: String, username: String) {
        accessToken = access
        refreshToken = refresh
        p.edit().remove("refresh_pending").commit()
        displayName = name
        accountUsername = username.trim().lowercase()
    }

    /** Store one pending refresh request identity encrypted with the Android Keystore key. */
    fun prepareRefreshReplayIdempotencyKey(currentRefreshToken: String): String? = synchronized(refreshReplayLock) {
        if (currentRefreshToken.isBlank()) return@synchronized null
        val raw = p.getString("refresh_pending", null)
        val existing = if (raw != null) {
            val plaintext = crypto.decrypt(raw) ?: return@synchronized null
            try {
                val json = JSONObject(plaintext)
                PendingRefreshReplayRequest(
                    refreshToken = json.getString("refreshToken"),
                    idempotencyKey = json.getString("idempotencyKey")
                )
            } catch (_: Exception) {
                // Do not replace unreadable pending identity; a new key could trigger reuse detection.
                return@synchronized null
            }
        } else null

        val newKey = newRefreshIdempotencyKey()
        val pending = RefreshReplayRequestPolicy.resolve(existing, currentRefreshToken, newKey)
            ?: return@synchronized null
        if (pending == existing) return@synchronized pending.idempotencyKey

        val encoded = JSONObject()
            .put("refreshToken", pending.refreshToken)
            .put("idempotencyKey", pending.idempotencyKey)
            .toString()
        val encrypted = crypto.encrypt(encoded) ?: return@synchronized null
        if (!p.edit().putString("refresh_pending", encrypted).commit()) return@synchronized null
        val readBack = p.getString("refresh_pending", null)?.let(crypto::decrypt) ?: return@synchronized null
        val verified = try {
            val json = JSONObject(readBack)
            PendingRefreshReplayRequest(json.getString("refreshToken"), json.getString("idempotencyKey"))
        } catch (_: Exception) {
            return@synchronized null
        }
        if (verified != pending) return@synchronized null
        pending.idempotencyKey
    }

    fun clearPendingRefreshReplay(expectedRefreshToken: String) {
        synchronized(refreshReplayLock) {
            val raw = p.getString("refresh_pending", null) ?: return@synchronized
            val plaintext = crypto.decrypt(raw) ?: return@synchronized
            val pending = try {
                val json = JSONObject(plaintext)
                PendingRefreshReplayRequest(json.getString("refreshToken"), json.getString("idempotencyKey"))
            } catch (_: Exception) {
                return@synchronized
            }
            if (RefreshReplayRequestPolicy.shouldClear(pending, expectedRefreshToken)) {
                p.edit().remove("refresh_pending").commit()
            }
        }
    }

    fun updateTokens(access: String, refresh: String, expectedRefreshToken: String): Boolean = synchronized(refreshReplayLock) {
        if (refreshToken != expectedRefreshToken || access.isBlank() || refresh.isBlank()) return@synchronized false
        val encryptedAccess = crypto.encrypt(access) ?: return@synchronized false
        val encryptedRefresh = crypto.encrypt(refresh) ?: return@synchronized false
        val committed = p.edit()
            .putString("at2", encryptedAccess)
            .putString("rt2", encryptedRefresh)
            .commit()
        committed && accessToken == access && refreshToken == refresh
    }

    private fun newRefreshIdempotencyKey(): String? = try {
        val bytes = ByteArray(32)
        SecureRandom().nextBytes(bytes)
        Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
    } catch (_: Exception) {
        null
    }

    /** Clear only the session that produced this refresh response; never erase a newer login. */
    fun clearIfRefreshTokenMatches(expectedRefreshToken: String): Boolean = synchronized(refreshReplayLock) {
        if (!RefreshReplayRequestPolicy.shouldClearSession(refreshToken, expectedRefreshToken)) return@synchronized false
        clearLocked()
        true
    }

    /** Credentials are cleared on logout while installation identity remains stable for device binding. */
    fun clear() {
        synchronized(refreshReplayLock) { clearLocked() }
    }

    private fun clearLocked() {
        p.edit().remove("at2").remove("rt2").remove("refresh_pending")
            .remove("name").remove("account_username").remove("at").remove("rt").commit()
        sessionExpired.value = false
    }
}
