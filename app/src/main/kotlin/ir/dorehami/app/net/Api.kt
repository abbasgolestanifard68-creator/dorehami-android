package ir.dorehami.app.net

import ir.dorehami.app.Config
import ir.dorehami.app.data.SessionStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject
import org.json.JSONArray
import java.net.HttpURLConnection
import java.net.URL

sealed class ApiResult {
    data class Ok(val json: JSONObject) : ApiResult()
    data class Fail(val code: String, val message: String, val status: Int = 0) : ApiResult()
}

object Api {
    private val refreshLock = Mutex()

    suspend fun post(path: String, body: JSONObject, token: String? = null): ApiResult = withContext(Dispatchers.IO) {
        try {
            val c = URL(Config.API_BASE + "/v1" + path).openConnection() as HttpURLConnection
            c.requestMethod = "POST"
            c.connectTimeout = 15000
            c.readTimeout = 20000
            c.doOutput = true
            c.setRequestProperty("Content-Type", "application/json; charset=utf-8")
            if (token != null) c.setRequestProperty("Authorization", "Bearer $token")
            c.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            val status = c.responseCode
            val text = (if (status in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: "{}"
            val json = parsePayload(text)
            if (status in 200..299) ApiResult.Ok(json)
            else {
                val error = json.optJSONObject("error") ?: json
                ApiResult.Fail(error.optString("code", "error"), error.optString("message", "خطایی رخ داد."), status)
            }
        } catch (e: Exception) {
            ApiResult.Fail("network", "اتصال به سرور برقرار نشد.")
        }
    }

    suspend fun get(path: String, token: String? = null): ApiResult = withContext(Dispatchers.IO) {\n        try {\n            val c = URL(Config.API_BASE + "/v1" + path).openConnection() as HttpURLConnection\n            c.requestMethod = "GET"\n            c.connectTimeout = 15000\n            c.readTimeout = 20000\n            if (token != null) c.setRequestProperty("Authorization", "Bearer $token")\n            val status = c.responseCode\n            val text = (if (status in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: "{}"\n            val json = parsePayload(text)\n            if (status in 200..299) ApiResult.Ok(json) else {\n                val error = json.optJSONObject("error") ?: json\n                ApiResult.Fail(error.optString("code", "error"), error.optString("message", "خطایی رخ داد."), status)\n            }\n        } catch (e: Exception) { ApiResult.Fail("network", "اتصال به سرور برقرار نشد.") }\n    }\n\n    private fun parsePayload(text: String): JSONObject = try {\n        if (text.trimStart().startsWith("[")) JSONObject().put("items", JSONArray(text)) else JSONObject(text)\n    } catch (e: Exception) { JSONObject() }\n\n    suspend fun getAuthed(path: String, store: SessionStore): ApiResult {\n        val first = get(path, store.accessToken)\n        if (first !is ApiResult.Fail || first.status != 401) return first\n        return if (refresh(store)) get(path, store.accessToken) else first\n    }\n\n    /** درخواست با توکن؛ اگر 401 شد یک‌بار توکن را تمدید می‌کند و دوباره تلاش می‌کند. */
    suspend fun postAuthed(path: String, body: JSONObject, store: SessionStore): ApiResult {
        val first = post(path, body, store.accessToken)
        if (first !is ApiResult.Fail || first.status != 401) return first
        return if (refresh(store)) post(path, body, store.accessToken) else first
    }

    /** Refresh token rotation against the versioned NestJS authentication API. */
    private suspend fun refresh(store: SessionStore): Boolean = refreshLock.withLock {
        val rt = store.refreshToken ?: return false
        val r = post("/auth/session/refresh", JSONObject().put("refreshToken", rt))
        val json = (r as? ApiResult.Ok)?.json ?: return false
        val access = json.optString("accessToken").takeIf { it.isNotBlank() } ?: return false
        val refresh = json.optString("refreshToken").takeIf { it.isNotBlank() } ?: return false
        store.updateTokens(access, refresh)
        true
    }
}
