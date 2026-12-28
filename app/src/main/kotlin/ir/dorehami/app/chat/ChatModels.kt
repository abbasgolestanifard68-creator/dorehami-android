package ir.dorehami.app.chat

enum class ConversationKind { DIRECT, GROUP }

data class Conversation(val id: String, val title: String, val lastMessage: String, val timeMillis: Long, val unread: Int = 0, val kind: ConversationKind = ConversationKind.DIRECT)

enum class MessageStatus { SENDING, SENT, DELIVERED, READ, FAILED }

data class Message(
    val id: String,
    val conversationId: String,
    val text: String,
    val mine: Boolean,
    val timeMillis: Long,
    val status: MessageStatus = MessageStatus.SENT,
)

/** خطای قابل نمایش به کاربر هنگام کار با چت (مثلاً قطع اتصال). */
class ChatException(message: String) : Exception(message)

/** لایهٔ داده چت؛ انتخاب منبع در ChatRepositoryFactory و بر اساس نوع build و feature gate انجام می‌شود. */
interface ChatRepository {
    suspend fun conversations(): List<Conversation>
    suspend fun messages(conversationId: String): List<Message>
    suspend fun send(conversationId: String, text: String): Message
}
