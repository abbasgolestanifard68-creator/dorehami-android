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
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.OkHttpClient

sealed class ApiResult {
    data class Ok(val json: JSONObject) : ApiResult()
    data class Fail(val code: String, val message: String, val status: Int = 0) : ApiResult()
}

object Api {
    private val refreshLock = Mutex()
    private val httpClient = OkHttpClient()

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

    suspend fun get(path: String, token: String? = null): ApiResult = withContext(Dispatchers.IO) {
        try {
            val c = URL(Config.API_BASE + "/v1" + path).openConnection() as HttpURLConnection
            c.requestMethod = "GET"
            c.connectTimeout = 15000
            c.readTimeout = 20000
            if (token != null) c.setRequestProperty("Authorization", "Bearer $token")
            val status = c.responseCode
            val text = (if (status in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: "{}"
            val json = parsePayload(text)
            if (status in 200..299) ApiResult.Ok(json) else {
                val error = json.optJSONObject("error") ?: json
                ApiResult.Fail(error.optString("code", "error"), error.optString("message", "خطایی رخ داد."), status)
            }
        } catch (e: Exception) { ApiResult.Fail("network", "اتصال به سرور برقرار نشد.") }
    }

    private fun parsePayload(text: String): JSONObject = try {
        if (text.trimStart().startsWith("[")) JSONObject().put("items", JSONArray(text)) else JSONObject(text)
    } catch (e: Exception) { JSONObject() }

    suspend fun getAuthed(path: String, store: SessionStore): ApiResult {
        val first = get(path, store.accessToken)
        if (first !is ApiResult.Fail || first.status != 401) return first
        return if (refresh(store)) get(path, store.accessToken) else first
    }

    /** درخواست با توکن؛ اگر 401 شد یک‌بار توکن را تمدید می‌کند و دوباره تلاش می‌کند. */
    suspend fun postAuthed(path: String, body: JSONObject, store: SessionStore): ApiResult {
        val first = post(path, body, store.accessToken)
        if (first !is ApiResult.Fail || first.status != 401) return first
        return if (refresh(store)) post(path, body, store.accessToken) else first
    }


    suspend fun patch(path: String, body: JSONObject, token: String? = null): ApiResult = withContext(Dispatchers.IO) {
        try {
            // HttpURLConnection on Android does not consistently support PATCH; use OkHttp for this verb.
            val requestBody = body.toString().toRequestBody("application/json; charset=utf-8".toMediaType())
            val builder = Request.Builder().url(Config.API_BASE + "/v1" + path).patch(requestBody)
                .header("Accept", "application/json")
            if (token != null) builder.header("Authorization", "Bearer $token")
            httpClient.newCall(builder.build()).execute().use { response ->
                val status = response.code
                val text = response.body?.string() ?: "{}"
                val json = parsePayload(text)
                if (status in 200..299) ApiResult.Ok(json) else {
                    val error = json.optJSONObject("error") ?: json
                    ApiResult.Fail(error.optString("code", "error"), error.optString("message", "خطایی رخ داد."), status)
                }
            }
            if (status in 200..299) ApiResult.Ok(json) else {
                val error = json.optJSONObject("error") ?: json
                ApiResult.Fail(error.optString("code", "error"), error.optString("message", "خطایی رخ داد."), status)
            }
        } catch (e: Exception) { ApiResult.Fail("network", "اتصال به سرور برقرار نشد.") }
    }

    suspend fun delete(path: String, token: String? = null): ApiResult = withContext(Dispatchers.IO) {
        try {
            val c = URL(Config.API_BASE + "/v1" + path).openConnection() as HttpURLConnection
            c.requestMethod = "DELETE"
            c.connectTimeout = 15000
            c.readTimeout = 20000
            if (token != null) c.setRequestProperty("Authorization", "Bearer $token")
            val status = c.responseCode
            val text = (if (status in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: "{}"
            val json = parsePayload(text)
            if (status in 200..299) ApiResult.Ok(json) else {
                val error = json.optJSONObject("error") ?: json
                ApiResult.Fail(error.optString("code", "error"), error.optString("message", "خطایی رخ داد."), status)
            }
        } catch (e: Exception) { ApiResult.Fail("network", "اتصال به سرور برقرار نشد.") }
    }

    suspend fun patchAuthed(path: String, body: JSONObject, store: SessionStore): ApiResult {
        val first = patch(path, body, store.accessToken)
        if (first !is ApiResult.Fail || first.status != 401) return first
        return if (refresh(store)) patch(path, body, store.accessToken) else first
    }

    suspend fun deleteAuthed(path: String, store: SessionStore): ApiResult {
        val first = delete(path, store.accessToken)
        if (first !is ApiResult.Fail || first.status != 401) return first
        return if (refresh(store)) delete(path, store.accessToken) else first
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
