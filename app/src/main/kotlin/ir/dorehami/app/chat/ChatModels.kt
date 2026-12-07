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

data class GroupMember(
    val username: String,
    val role: String,
    val joinedAt: Long = 0L,
)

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

data class MessagePage(
    val messages: List<Message>,
    val hasMore: Boolean,
    val nextCursor: String?,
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
    suspend fun messagePage(conversationId: String, before: String? = null, limit: Int = 50): MessagePage
    suspend fun markRead(conversationId: String, messageId: String)
    suspend fun send(conversationId: String, text: String): Message
    suspend fun reportMessage(conversationId: String, messageId: String, reasonKey: String, details: String)
    suspend fun reportsAgainstMe(): List<ModerationReport>
    suspend fun myAppeals(): List<ModerationAppeal>
    suspend fun submitAppeal(reportId: String, reason: String): ModerationAppeal
    suspend fun groupMembers(conversationId: String): List<GroupMember>
    suspend fun addGroupMember(conversationId: String, username: String)
    suspend fun removeGroupMember(conversationId: String, username: String)
    suspend fun leaveGroup(conversationId: String)
    suspend fun renameGroup(conversationId: String, title: String)
    suspend fun transferGroupOwnership(conversationId: String, username: String)
}
