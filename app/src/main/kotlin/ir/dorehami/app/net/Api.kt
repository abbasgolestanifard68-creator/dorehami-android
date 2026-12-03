package ir.dorehami.app.net

import ir.dorehami.app.Config
import ir.dorehami.app.data.SessionStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

sealed class ApiResult {
    data class Ok(val json: JSONObject) : ApiResult()
    data class Fail(val code: String, val message: String, val status: Int = 0) : ApiResult()
}

object Api {
    private val refreshLock = Mutex()

    suspend fun post(path: String, body: JSONObject, token: String? = null): ApiResult = request("POST", path, body, token)

    suspend fun get(path: String, token: String? = null): ApiResult = request("GET", path, null, token)

    private suspend fun request(method: String, path: String, body: JSONObject?, token: String?): ApiResult = withContext(Dispatchers.IO) {
        var connection: HttpURLConnection? = null
        try {
            connection = URL(Config.API_BASE + "/v1" + path).openConnection() as HttpURLConnection
            connection.requestMethod = method
            connection.connectTimeout = 15000
            connection.readTimeout = 20000
            connection.setRequestProperty("Accept", "application/json")
            if (token != null) connection.setRequestProperty("Authorization", "Bearer $token")
            if (body != null) {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                connection.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            }
            val status = connection.responseCode
            val text = (if (status in 200..299) connection.inputStream else connection.errorStream)
                ?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: "{}"
            val json = try { JSONObject(text) } catch (e: Exception) { JSONObject() }
            if (status in 200..299) {
                ApiResult.Ok(json)
            } else {
                // هم‌شکل {"error":{"code","message"}} (قرارداد مصوب) و {"code","message"}
                val nested = json.optJSONObject("error")
                val code = nested?.optString("code")?.takeIf { it.isNotBlank() } ?: json.optString("code", "error")
                val message = nested?.optString("message")?.takeIf { it.isNotBlank() }
                    ?: json.optString("message", "خطایی رخ داد.")
                ApiResult.Fail(code, message, status)
            }
        } catch (e: Exception) {
            ApiResult.Fail("network", "اتصال به سرور برقرار نشد.")
        } finally {
            connection?.disconnect()
        }
    }

    /** درخواست با توکن؛ اگر 401 شد یک‌بار توکن را تمدید می‌کند و دوباره تلاش می‌کند. */
    suspend fun postAuthed(path: String, body: JSONObject, store: SessionStore): ApiResult =
        authed(store) { post(path, body, it) }

    suspend fun getAuthed(path: String, store: SessionStore): ApiResult =
        authed(store) { get(path, it) }

    private suspend fun authed(store: SessionStore, call: suspend (String?) -> ApiResult): ApiResult {
        val first = call(store.accessToken)
        if (first !is ApiResult.Fail || first.status != 401) return first
        return if (refresh(store)) call(store.accessToken) else first
    }

    /**
     * فرض: POST /v1/auth/refresh با {"refreshToken"} و پاسخی هم‌شکل ورود. باید با بک‌اند تأیید شود.
     * اگر سرور refresh token را رد کند (401 یا 403)، نشست پاک می‌شود و کاربر به صفحهٔ ورود می‌رود.
     * خطای شبکه نشست را پاک نمی‌کند.
     */
    private suspend fun refresh(store: SessionStore): Boolean = refreshLock.withLock {
        val rt = store.refreshToken ?: return false
        val r = post("/auth/refresh", JSONObject().put("refreshToken", rt))
        if (r is ApiResult.Fail && (r.status == 401 || r.status == 403)) {
            store.clear()
            store.sessionExpired.value = true
            return false
        }
        val t = (r as? ApiResult.Ok)?.json?.optJSONObject("tokens") ?: return false
        val access = t.optString("accessToken")
        val refresh = t.optString("refreshToken", rt)
        if (access.isBlank() || refresh.isBlank()) return false
        store.updateTokens(access, refresh)
        true
    }
}
