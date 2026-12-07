package ir.dorehami.app.chat

import ir.dorehami.app.data.SessionStore
import ir.dorehami.app.net.Api
import ir.dorehami.app.net.ApiResult
import org.json.JSONArray
import org.json.JSONObject

/**
 * اتصال به API پیام‌رسانی احراز هویت‌شده؛ تا آماده‌شدن محیط Staging فعال نمی‌شود
 * (Config.USE_FAKE_CHAT = true).
 */
class ApiChatRepository(private val store: SessionStore) : ChatRepository {

    override suspend fun conversations(): List<Conversation> {
        val arr = ok(Api.getAuthed("/conversations", store)).optJSONArray("conversations") ?: JSONArray()
        return (0 until arr.length()).map { i ->
            val o = arr.getJSONObject(i)
            Conversation(
                id = o.getString("id"),
                title = o.optString("title"),
                lastMessage = o.optString("lastMessage"),
                timeMillis = o.optLong("lastMessageAt"),
                unread = o.optInt("unread"),
                kind = if (o.optString("kind") == "group") ConversationKind.GROUP else ConversationKind.DIRECT,
            )
        }
    }

    override suspend fun messages(conversationId: String): List<Message> =
        messagePage(conversationId, null, 50).messages

    override suspend fun messagePage(conversationId: String, before: String?, limit: Int): MessagePage {
        val safeLimit = limit.coerceIn(1, 100)
        val cursor = before?.let { "&before=$it" } ?: ""
        val response = ok(Api.getAuthed("/conversations/$conversationId/messages?limit=$safeLimit$cursor", store))
        val arr = response.optJSONArray("messages") ?: JSONArray()
        return MessagePage(
            messages = (0 until arr.length()).map { parse(arr.getJSONObject(it), conversationId) },
            hasMore = response.optBoolean("hasMore", false),
            nextCursor = response.optString("nextCursor").takeIf { it.isNotBlank() && it != "null" },
        )
    }

    override suspend fun markRead(conversationId: String, messageId: String) {
        ok(Api.postAuthed(
            "/conversations/$conversationId/read",
            JSONObject().put("messageId", messageId),
            store,
        ))
    }

    override suspend fun send(conversationId: String, text: String): Message {
        val j = ok(Api.postAuthed("/conversations/$conversationId/messages", JSONObject().put("text", text), store))
        val o = j.optJSONObject("message") ?: throw ChatException("پاسخ سرور نامعتبر بود.")
        return parse(o, conversationId)
    }

    override suspend fun reportMessage(conversationId: String, messageId: String, reasonKey: String, details: String) {
        ok(Api.postAuthed(
            "/conversations/$conversationId/messages/$messageId/report",
            JSONObject().put("reasonKey", reasonKey).put("details", details),
            store,
        ))
    }

    override suspend fun reportsAgainstMe(): List<ModerationReport> {
        val arr = ok(Api.getAuthed("/moderation/reports/against-me", store)).optJSONArray("reports") ?: JSONArray()
        return (0 until arr.length()).map { i ->
            val o = arr.getJSONObject(i)
            ModerationReport(
                reportId = o.getString("reportId"),
                messageText = o.optString("messageText"),
                reasonKey = o.optString("reasonKey"),
                decisionReason = o.optString("decisionReason"),
                appealStatus = o.optString("appealStatus").takeIf { it.isNotBlank() && it != "null" },
                appealDecisionReason = o.optString("appealDecisionReason").takeIf { it.isNotBlank() && it != "null" },
            )
        }
    }

    override suspend fun myAppeals(): List<ModerationAppeal> {
        val arr = ok(Api.getAuthed("/moderation/reports/mine", store)).optJSONArray("appeals") ?: JSONArray()
        return (0 until arr.length()).map { i ->
            val o = arr.getJSONObject(i)
            ModerationAppeal(
                id = o.getString("id"),
                reportId = o.getString("reportId"),
                status = o.optString("status"),
                decisionReason = o.optString("decisionReason"),
            )
        }
    }

    override suspend fun submitAppeal(reportId: String, reason: String): ModerationAppeal {
        val response = ok(Api.postAuthed(
            "/moderation/reports/$reportId/appeal",
            JSONObject().put("reason", reason),
            store,
        ))
        val o = response.optJSONObject("appeal") ?: throw ChatException("پاسخ ثبت اعتراض نامعتبر بود.")
        return ModerationAppeal(
            id = o.getString("id"),
            reportId = o.getString("reportId"),
            status = o.optString("status"),
        )
    }

    override suspend fun groupMembers(conversationId: String): List<GroupMember> {
        val arr = ok(Api.getAuthed("/conversations/$conversationId/members", store)).optJSONArray("members") ?: JSONArray()
        return (0 until arr.length()).map { i ->
            val o = arr.getJSONObject(i)
            GroupMember(o.optString("username"), o.optString("role"), o.optLong("joinedAt"))
        }
    }

    override suspend fun addGroupMember(conversationId: String, username: String) {
        ok(Api.postAuthed("/conversations/$conversationId/members", JSONObject().put("username", username), store))
    }

    override suspend fun removeGroupMember(conversationId: String, username: String) {
        ok(Api.deleteAuthed("/conversations/$conversationId/members/${username}", store))
    }

    override suspend fun leaveGroup(conversationId: String) {
        ok(Api.postAuthed("/conversations/$conversationId/leave", JSONObject(), store))
    }

    override suspend fun renameGroup(conversationId: String, title: String) {
        ok(Api.patchAuthed("/conversations/$conversationId/title", JSONObject().put("title", title), store))
    }

    override suspend fun transferGroupOwnership(conversationId: String, username: String) {
        ok(Api.postAuthed("/conversations/$conversationId/transfer-owner", JSONObject().put("username", username), store))
    }

    private fun ok(r: ApiResult): JSONObject = when (r) {
        is ApiResult.Ok -> r.json
        is ApiResult.Fail -> throw ChatException(r.message)
    }

    private fun parse(o: JSONObject, conversationId: String) = Message(
        id = o.getString("id"),
        conversationId = conversationId,
        text = o.optString("text"),
        mine = o.optBoolean("mine"),
        timeMillis = o.optLong("createdAt"),
        status = when (o.optString("status").lowercase()) {
            "sending" -> MessageStatus.SENDING
            "delivered" -> MessageStatus.DELIVERED
            "read" -> MessageStatus.READ
            "failed" -> MessageStatus.FAILED
            else -> MessageStatus.SENT
        },
        senderUsername = o.optString("senderUsername"),
        senderIsVerified = o.optBoolean("senderIsVerified", false),
    )
}
