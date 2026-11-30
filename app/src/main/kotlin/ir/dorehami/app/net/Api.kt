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

    suspend fun post(path: String, body: JSONObject, token: String? = null): ApiResult = withContext(Dispatchers.IO) {
        var connection: HttpURLConnection? = null
        try {
            connection = URL(Config.API_BASE + "/v1" + path).openConnection() as HttpURLConnection
            connection.requestMethod = "POST"
            connection.connectTimeout = 15000
            connection.readTimeout = 20000
            connection.doOutput = true
            connection.setRequestProperty("Content-Type", "application/json; charset=utf-8")
            connection.setRequestProperty("Accept", "application/json")
            if (token != null) connection.setRequestProperty("Authorization", "Bearer $token")
            connection.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: "{}"
            val json = try { JSONObject(text) } catch (_: Exception) { JSONObject() }
            if (status in 200..299) {
                ApiResult.Ok(json)
            } else {
                val nested = json.optJSONObject("error")
                ApiResult.Fail(
                    code = nested?.optString("code")?.takeIf { !it.isNullOrBlank() }
                        ?: json.optString("code", "error"),
                    message = nested?.optString("message")?.takeIf { !it.isNullOrBlank() }
                        ?: json.optString("message", "خطایی رخ داد."),
                    status = status
                )
            }
        } catch (_: Exception) {
            ApiResult.Fail("NETWORK_ERROR", "اتصال به سرور برقرار نشد.")
        } finally {
            connection?.disconnect()
        }
    }

    /** درخواست با توکن؛ اگر 401 شد یک‌بار توکن را تمدید می‌کند و دوباره تلاش می‌کند. */
    suspend fun postAuthed(path: String, body: JSONObject, store: SessionStore): ApiResult {
        val first = post(path, body, store.accessToken)
        if (first !is ApiResult.Fail || first.status != 401) return first
        return if (refresh(store)) post(path, body, store.accessToken) else first
    }

    /** قرارداد refresh باید با Backend تست شود؛ توکن refresh در هر بار استفاده rotate می‌شود. */
    private suspend fun refresh(store: SessionStore): Boolean = refreshLock.withLock {
        val rt = store.refreshToken ?: return false
        val r = post("/auth/refresh", JSONObject().put("refreshToken", rt))
        val t = (r as? ApiResult.Ok)?.json?.optJSONObject("tokens") ?: return false
        val access = t.optString("accessToken")
        val refresh = t.optString("refreshToken")
        if (access.isBlank() || refresh.isBlank()) return false
        store.updateTokens(access, refresh)
        true
    }
}
