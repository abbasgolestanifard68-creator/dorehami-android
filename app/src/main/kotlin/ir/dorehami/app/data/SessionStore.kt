package ir.dorehami.app.data

import android.content.Context
import java.util.UUID
import kotlinx.coroutines.flow.MutableStateFlow

/** ذخیرهٔ نشست در حافظهٔ خصوصی اپ؛ توکن‌ها با کلید Keystore رمزنگاری می‌شوند. */
class SessionStore(context: Context) {
    private val p = context.getSharedPreferences("session", Context.MODE_PRIVATE)
    private val crypto = TokenCrypto()
    val sessionExpired = MutableStateFlow(false)

    init {
        if (p.contains("at") || p.contains("rt")) p.edit().remove("at").remove("rt").apply()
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
        displayName = name
        accountUsername = username.trim().lowercase()
    }

    fun updateTokens(access: String, refresh: String) {
        accessToken = access
        refreshToken = refresh
    }

    /** Credentials are cleared on logout while installation identity remains stable for device binding. */
    fun clear() {
        p.edit().remove("at2").remove("rt2").remove("name").remove("account_username").remove("at").remove("rt").apply()
        sessionExpired.value = false
    }
}
