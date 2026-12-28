package ir.dorehami.app.chat

import java.time.Instant

internal object ChatApiMapper {
    fun conversation(
        id: String,
        title: String,
        lastMessage: String,
        lastMessageAt: String,
        unread: Int,
    ): Conversation = Conversation(
        id = id,
        title = title.ifBlank { "گفتگوی خصوصی" },
        lastMessage = lastMessage,
        timeMillis = timestampMillis(lastMessageAt),
        unread = unread,
        kind = ConversationKind.DIRECT,
    )

    fun message(
        id: String,
        conversationId: String,
        text: String,
        mine: Boolean,
        sequence: Long,
        createdAt: String,
        status: String,
    ): Message = Message(
        id = id,
        conversationId = conversationId,
        text = text,
        mine = mine,
        timeMillis = timestampMillis(createdAt),
        status = when (status.lowercase()) {
            "sending" -> MessageStatus.SENDING
            "delivered" -> MessageStatus.DELIVERED
            "read" -> MessageStatus.READ
            "failed" -> MessageStatus.FAILED
            else -> MessageStatus.SENT
        },
        sequence = sequence,
    )

    fun timestampMillis(value: String): Long {
        if (value.isBlank() || value == "null") return 0L
        return runCatching { Instant.parse(value).toEpochMilli() }
            .getOrElse { value.toLongOrNull() ?: 0L }
    }
}
