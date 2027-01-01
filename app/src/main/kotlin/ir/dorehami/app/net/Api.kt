package ir.dorehami.app.net

import ir.dorehami.app.Config
import ir.dorehami.app.data.SessionStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject
import org.json.JSONArray
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.OkHttpClient
import java.net.HttpURLConnection

sealed class ApiResult {
    data class Ok(val json: JSONObject) : ApiResult()
    data class Fail(val code: String, val message: String, val status: Int = 0) : ApiResult()
}

object Api {
    private val refreshLock = Mutex()
    private val httpClient = OkHttpClient.Builder()
        .followRedirects(false)
        .followSslRedirects(false)
        .build()

    private fun apiNotConfigured() = ApiResult.Fail(
        "api_not_configured",
        "اتصال امن سرور هنوز توسط مالک پروژه تأیید نشده است.",
    )

    private fun failure(json: JSONObject, status: Int): ApiResult.Fail {
        val nested = json.optJSONObject("error")
        return ApiResult.Fail(
            nested?.optString("code", json.optString("code", "error")) ?: json.optString("code", "error"),
            nested?.optString("message", json.optString("message", "خطایی رخ داد.")) ?: json.optString("message", "خطایی رخ داد."),
            status,
        )
    }

    suspend fun post(path: String, body: JSONObject, token: String? = null, headers: Map<String, String> = emptyMap()): ApiResult = request("POST", path, body, token, headers)

    suspend fun get(path: String, token: String? = null): ApiResult = request("GET", path, null, token)

    private suspend fun request(method: String, path: String, body: JSONObject?, token: String?, headers: Map<String, String> = emptyMap()): ApiResult = withContext(Dispatchers.IO) {
        try {
            val endpoint = ApiEndpointPolicy.resolve(Config.API_BASE, path) ?: return@withContext apiNotConfigured()
            val c = endpoint.openConnection() as HttpURLConnection
            c.instanceFollowRedirects = false
            c.requestMethod = method
            c.connectTimeout = 15000
            c.readTimeout = 20000
            if (token != null) c.setRequestProperty("Authorization", "Bearer $token")
            headers.forEach { (name, value) -> c.setRequestProperty(name, value) }
            if (body != null) {
                c.doOutput = true
                c.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                c.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            }
            val status = c.responseCode
            val text = (if (status in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: "{}"
            val json = try { if (text.trimStart().startsWith("[")) JSONObject().put("items", JSONArray(text)) else JSONObject(text) } catch (e: Exception) { JSONObject() }
            if (status in 200..299) ApiResult.Ok(json)
            else failure(json, status)
        } catch (e: Exception) {
            ApiResult.Fail("network", "اتصال به سرور برقرار نشد.")
        }
    }

    /** درخواست با توکن؛ اگر 401 شد یک‌بار توکن را تمدید می‌کند و دوباره تلاش می‌کند. */
    suspend fun postAuthed(path: String, body: JSONObject, store: SessionStore): ApiResult =
        authed(store) { post(path, body, it) }

    suspend fun postAuthedWithHeaders(
        path: String,
        body: JSONObject,
        store: SessionStore,
        headers: Map<String, String>,
    ): ApiResult = authed(store) { post(path, body, it, headers) }

    suspend fun getAuthed(path: String, store: SessionStore): ApiResult =
        authed(store) { get(path, it) }

    private suspend fun authed(store: SessionStore, call: suspend (String?) -> ApiResult): ApiResult {
        val first = call(store.accessToken)
        if (first !is ApiResult.Fail || first.status != 401) return first
        return if (refresh(store)) call(store.accessToken) else first
    }


    /** Uploads bytes to a short-lived provider-signed URL. No app bearer token is sent. */
    suspend fun putBytes(url: String, bytes: ByteArray, contentType: String, headers: Map<String, String>): ApiResult = withContext(Dispatchers.IO) {
        try {
            if (!url.startsWith("https://") || bytes.isEmpty()) return@withContext ApiResult.Fail("invalid_upload_target", "نشانی آپلود معتبر نیست.")
            val body = bytes.toRequestBody(contentType.toMediaType())
            val builder = Request.Builder().url(url).put(body).header("Accept", "application/json")
            headers.forEach { (name, value) ->
                if (name.isNotBlank() && value.isNotBlank() &&
                    !name.equals("Authorization", ignoreCase = true) &&
                    !name.contains("\r") && !name.contains("\n") &&
                    !value.contains("\r") && !value.contains("\n")) {
                    builder.header(name, value)
                }
            }
            httpClient.newCall(builder.build()).execute().use { response ->
                if (response.isSuccessful) ApiResult.Ok(JSONObject())
                else ApiResult.Fail("storage_upload_failed", "بارگذاری تصویر ناموفق بود.", response.code)
            }
        } catch (_: Exception) {
            ApiResult.Fail("storage_upload_failed", "بارگذاری تصویر ناموفق بود.")
        }
    }

    suspend fun put(path: String, body: JSONObject, token: String? = null): ApiResult = withContext(Dispatchers.IO) {
        try {
            val requestBody = body.toString().toRequestBody("application/json; charset=utf-8".toMediaType())
            val builder = Request.Builder().url(ApiEndpointPolicy.resolve(Config.API_BASE, path)?.toString() ?: return@withContext apiNotConfigured()).put(requestBody)
                .header("Accept", "application/json")
            if (token != null) builder.header("Authorization", "Bearer $token")
            httpClient.newCall(builder.build()).execute().use { response ->
                val text = response.body?.string() ?: "{}"
                val json = try { if (text.trimStart().startsWith("[")) JSONObject().put("items", JSONArray(text)) else JSONObject(text) } catch (_: Exception) { JSONObject() }
                if (response.isSuccessful) ApiResult.Ok(json) else failure(json, response.code)
            }
        } catch (_: Exception) { ApiResult.Fail("network", "اتصال به سرور برقرار نشد.") }
    }

    suspend fun patch(path: String, body: JSONObject, token: String? = null): ApiResult = withContext(Dispatchers.IO) {
        try {
            val requestBody = body.toString().toRequestBody("application/json; charset=utf-8".toMediaType())
            val builder = Request.Builder().url(ApiEndpointPolicy.resolve(Config.API_BASE, path)?.toString() ?: return@withContext apiNotConfigured()).patch(requestBody)
                .header("Accept", "application/json")
            if (token != null) builder.header("Authorization", "Bearer $token")
            httpClient.newCall(builder.build()).execute().use { response ->
                val text = response.body?.string() ?: "{}"
                val json = try { if (text.trimStart().startsWith("[")) JSONObject().put("items", JSONArray(text)) else JSONObject(text) } catch (e: Exception) { JSONObject() }
                if (response.isSuccessful) ApiResult.Ok(json) else failure(json, response.code)
            }
        } catch (_: Exception) { ApiResult.Fail("network", "اتصال به سرور برقرار نشد.") }
    }

    suspend fun delete(path: String, token: String? = null): ApiResult = withContext(Dispatchers.IO) {
        try {
            val endpoint = ApiEndpointPolicy.resolve(Config.API_BASE, path) ?: return@withContext apiNotConfigured()
            val c = endpoint.openConnection() as HttpURLConnection
            c.instanceFollowRedirects = false
            c.requestMethod = "DELETE"
            c.connectTimeout = 15000
            c.readTimeout = 20000
            if (token != null) c.setRequestProperty("Authorization", "Bearer $token")
            val status = c.responseCode
            val text = (if (status in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: "{}"
            val json = try { if (text.trimStart().startsWith("[")) JSONObject().put("items", JSONArray(text)) else JSONObject(text) } catch (e: Exception) { JSONObject() }
            if (status in 200..299) ApiResult.Ok(json) else failure(json, status)
        } catch (_: Exception) { ApiResult.Fail("network", "اتصال به سرور برقرار نشد.") }
    }

    suspend fun putAuthed(path: String, body: JSONObject, store: SessionStore): ApiResult =
        authed(store) { put(path, body, it) }

    suspend fun patchAuthed(path: String, body: JSONObject, store: SessionStore): ApiResult =
        authed(store) { patch(path, body, it) }

    suspend fun deleteAuthed(path: String, store: SessionStore): ApiResult =
        authed(store) { delete(path, it) }

    /**
     * The pending key is durably stored before the request. Retries of the same
     * refresh token reuse it so a lost post-commit response can be replayed safely.
     * Definitive 401/403 clears the session; network and 5xx failures preserve it.
     */
    private suspend fun refresh(store: SessionStore): Boolean = refreshLock.withLock {
        val rt = withContext(Dispatchers.IO) { store.refreshToken } ?: return false
        val idempotencyKey = withContext(Dispatchers.IO) {
            store.prepareRefreshReplayIdempotencyKey(rt)
        } ?: return false
        val r = post(
            "/auth/session/refresh",
            JSONObject().put("refreshToken", rt),
            headers = mapOf("Idempotency-Key" to idempotencyKey)
        )
        if (r is ApiResult.Fail && (r.status == 401 || r.status == 403)) {
            val cleared = withContext(Dispatchers.IO) {
                store.clearIfRefreshTokenMatches(expectedRefreshToken = rt)
            }
            if (cleared) store.sessionExpired.value = true
            return false
        }
        val json = (r as? ApiResult.Ok)?.json ?: return false
        if (json.optString("status") != "authenticated") return false
        val access = json.optString("accessToken")
        val refresh = json.optString("refreshToken")
        if (access.isBlank() || refresh.isBlank()) return false
        val persisted = withContext(Dispatchers.IO) {
            store.updateTokens(access, refresh, expectedRefreshToken = rt)
        }
        if (!persisted) return false
        withContext(Dispatchers.IO) {
            store.clearPendingRefreshReplay(expectedRefreshToken = rt)
        }
        true
    }
}
