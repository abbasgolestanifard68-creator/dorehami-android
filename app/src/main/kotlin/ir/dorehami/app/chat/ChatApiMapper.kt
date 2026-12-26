package ir.dorehami.app.chat

import org.json.JSONObject
import java.time.Instant

internal object ChatApiMapper {
    fun conversation(json: JSONObject): Conversation = Conversation(
        id = json.getString("id"),
        title = json.optString("title").ifBlank { "گفتگوی خصوصی" },
        lastMessage = json.optString("lastMessage"),
        timeMillis = timestampMillis(json.optString("lastMessageAt")),
        unread = json.optInt("unread"),
        kind = ConversationKind.DIRECT,
    )

    fun lastMessageSequence(json: JSONObject): Long = json.optLong("lastMessageSequence")

    fun message(json: JSONObject, conversationId: String): Message = Message(
        id = json.getString("id"),
        conversationId = json.optString("conversationId", conversationId).ifBlank { conversationId },
        text = json.optString("text"),
        mine = json.optBoolean("mine"),
        timeMillis = timestampMillis(json.optString("createdAt")),
        status = when (json.optString("status").lowercase()) {
            "sending" -> MessageStatus.SENDING
            "delivered" -> MessageStatus.DELIVERED
            "read" -> MessageStatus.READ
            "failed" -> MessageStatus.FAILED
            else -> MessageStatus.SENT
        },
        sequence = json.optLong("sequence"),
    )

    private fun timestampMillis(value: String): Long {
        if (value.isBlank() || value == "null") return 0L
        return runCatching { Instant.parse(value).toEpochMilli() }
            .getOrElse { value.toLongOrNull() ?: 0L }
    }
}
