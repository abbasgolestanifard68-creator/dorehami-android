package ir.dorehami.app.chat

enum class ConversationKind { DIRECT, GROUP }

data class Conversation(
    val id: String,
    val title: String,
    val lastMessage: String,
    val timeMillis: Long,
    val unread: Int = 0,
    val kind: ConversationKind = ConversationKind.DIRECT,
)

enum class MessageStatus { SENDING, SENT, DELIVERED, READ, FAILED }

data class ModerationReport(
    val reportId: String,
    val messageText: String,
    val reasonKey: String,
    val decisionReason: String,
    val appealStatus: String? = null,
    val appealDecisionReason: String? = null,
)

data class ModerationAppeal(
    val id: String,
    val reportId: String,
    val status: String,
    val decisionReason: String = "",
)

data class Message(
    val id: String,
    val conversationId: String,
    val text: String,
    val mine: Boolean,
    val timeMillis: Long,
    val status: MessageStatus = MessageStatus.SENT,
    val senderUsername: String = "",
    val senderIsVerified: Boolean = false,
)

/** خطای قابل نمایش به کاربر هنگام کار با چت (مثلاً قطع اتصال). */
class ChatException(message: String) : Exception(message)

/** لایهٔ داده چت. با Config.USE_FAKE_CHAT بین داده نمونه و API واقعی عوض می‌شود. */
interface ChatRepository {
    suspend fun conversations(): List<Conversation>
    suspend fun messages(conversationId: String): List<Message>
    suspend fun send(conversationId: String, text: String): Message
    suspend fun reportMessage(conversationId: String, messageId: String, reasonKey: String, details: String)
    suspend fun reportsAgainstMe(): List<ModerationReport>
    suspend fun myAppeals(): List<ModerationAppeal>
    suspend fun submitAppeal(reportId: String, reason: String): ModerationAppeal
}
