package ir.dorehami.app.chat

/**
 * Used in non-debug builds until the chat API has passed HTTPS staging and E2E.
 * Never returns fabricated conversations to real users.
 */
class UnavailableChatRepository(
    private val message: String = "گفتگوها پس از راه‌اندازی محیط آزمایشی چت فعال می‌شوند.",
) : ChatRepository {
    override suspend fun conversations(): List<Conversation> = throw ChatException(message)

    override suspend fun messages(conversationId: String): List<Message> = throw ChatException(message)

    override suspend fun send(conversationId: String, text: String): Message = throw ChatException(message)
}
