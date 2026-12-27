package ir.dorehami.app.friends

import ir.dorehami.app.data.SessionStore
import ir.dorehami.app.net.Api
import ir.dorehami.app.net.ApiResult
import org.json.JSONObject
import java.net.URLEncoder

/** Thin authenticated client for the friendship API. No local/mock friend data is generated. */
class FriendsRepository(private val store: SessionStore) {
    suspend fun friends() = Api.getAuthed("/friends", store)
    suspend fun incoming() = Api.getAuthed("/friends/requests/incoming", store)
    suspend fun outgoing() = Api.getAuthed("/friends/requests/outgoing", store)
    suspend fun blocked() = Api.getAuthed("/users/blocked", store)
    suspend fun privacy() = Api.getAuthed("/friends/privacy", store)

    suspend fun search(type: String, value: String) =
        Api.getAuthed("/friends/search?type=${URLEncoder.encode(type, \"UTF-8\")}&value=${URLEncoder.encode(value, \"UTF-8\")}", store)

    suspend fun send(username: String) =
        Api.postAuthed("/friends/requests", JSONObject().put("username", username), store)

    suspend fun accept(requestId: String) =
        Api.postAuthed("/friends/requests/$requestId/accept", JSONObject(), store)

    suspend fun reject(requestId: String) =
        Api.postAuthed("/friends/requests/$requestId/reject", JSONObject(), store)

    suspend fun cancel(requestId: String) =
        Api.postAuthed("/friends/requests/$requestId/cancel", JSONObject(), store)

    suspend fun remove(userId: String) = Api.deleteAuthed("/friends/$userId", store)
    suspend fun block(userId: String) = Api.postAuthed("/users/$userId/block", JSONObject(), store)
    suspend fun unblock(userId: String) = Api.deleteAuthed("/users/$userId/block", store)

    suspend fun updatePrivacy(value: FriendRequestVisibility) =
        Api.patchAuthed("/friends/privacy", JSONObject().put("friendRequestVisibility", value.apiValue), store)

    fun message(result: ApiResult): String = when (result) {
        is ApiResult.Ok -> "عملیات با موفقیت انجام شد."
        is ApiResult.Fail -> when (result.code) {
            "network" -> "ارتباط با سرور برقرار نشد. اتصال اینترنت را بررسی کنید."
            "USER_NOT_AVAILABLE" -> "این کاربر در دسترس نیست یا تنظیمات حریم خصوصی او اجازه نمی‌دهد."
            "REQUEST_NOT_FOUND" -> "این درخواست دیگر معتبر نیست؛ فهرست را تازه‌سازی کنید."
            else -> result.message.ifBlank { "عملیات انجام نشد." }
        }
    }
}
