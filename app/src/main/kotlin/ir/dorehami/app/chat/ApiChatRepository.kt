package ir.dorehami.app.chat

import ir.dorehami.app.data.SessionStore
import ir.dorehami.app.net.Api
import ir.dorehami.app.net.ApiResult
import org.json.JSONObject
import java.util.UUID

/** Repository for the authenticated NestJS messaging API. Keep disabled until the backend is hosted. */
class ApiChatRepository(private val store:SessionStore):ChatRepository {
    override suspend fun conversations():List<Conversation> {
        val json=ok(Api.getAuthed("/conversations",store))
        val rows=json.optJSONArray("conversations") ?: return emptyList()
        return (0 until rows.length()).mapNotNull { i ->
            val r=rows.optJSONObject(i) ?: return@mapNotNull null
            Conversation(
                id=r.optString("id"),
                title=r.optString("title").ifBlank { "گفتگو" },
                lastMessage=r.optString("last_message"),
                timeMillis=r.optString("last_message_at").toEpochMillis(),
                unread=r.optInt("unread",0),
                kind=ConversationKind.fromApi(r.optString("kind")),
            )
        }
    }

    override suspend fun messages(conversationId:String):List<Message> {
        val json=ok(Api.getAuthed("/conversations/$conversationId/messages",store))
        val rows=json.optJSONArray("messages") ?: return emptyList()
        return (0 until rows.length()).mapNotNull { i ->
            val r=rows.optJSONObject(i) ?: return@mapNotNull null
            Message(
                id=r.optString("id"),
                conversationId=conversationId,
                text=r.optString("text"),
                mine=r.optBoolean("mine"),
                timeMillis=r.optLong("createdAt"),
                status=MessageStatus.SENT,
            )
        }
    }

    override suspend fun send(conversationId:String,text:String):Message {
        val json=ok(Api.postAuthed(
            "/conversations/$conversationId/messages",
            JSONObject().put("clientMessageId",UUID.randomUUID().toString()).put("text",text),
            store,
        ))
        val r=json.optJSONObject("message") ?: throw ChatException("پاسخ ارسال پیام از سرور معتبر نیست.")
        return Message(
            id=r.optString("id"),
            conversationId=conversationId,
            text=r.optString("text"),
            mine=r.optBoolean("mine",true),
            timeMillis=r.optLong("createdAt"),
            status=MessageStatus.SENT,
        )
    }

    private fun ok(result:ApiResult):JSONObject = when(result) {
        is ApiResult.Ok -> result.json
        is ApiResult.Fail -> throw ChatException(result.message.ifBlank { "ارتباط با سرویس پیام‌رسانی برقرار نشد." })
    }

    private fun String?.toEpochMillis():Long = try {
        if(this.isNullOrBlank()) 0L else java.time.Instant.parse(this).toEpochMilli()
    } catch(_:Exception) { 0L }
}
