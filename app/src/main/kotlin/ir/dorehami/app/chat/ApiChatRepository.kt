package ir.dorehami.app.chat

import ir.dorehami.app.data.SessionStore
import ir.dorehami.app.net.Api
import ir.dorehami.app.net.ApiResult
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/**
 * Adapter for the authenticated direct-messaging API.
 * It remains dormant while Config.USE_FAKE_CHAT is true.
 */
class ApiChatRepository(private val store: SessionStore) : ChatRepository {
    private val lastSequenceByConversation = mutableMapOf<String, Long>()
    private val pendingClientIds = mutableMapOf<Pair<String, String>, String>()

    override suspend fun conversations(): List<Conversation> {
        val response = ok(Api.getAuthed("/messaging/conversations", store))
        val arr = response.optJSONArray("conversations") ?: JSONArray()
        return (0 until arr.length()).map { index ->
            val json = arr.getJSONObject(index)
            val conversation = ChatApiMapper.conversation(
                id = json.getString("id"),
                title = json.optString("title"),
                lastMessage = json.optString("lastMessage"),
                lastMessageAt = json.optString("lastMessageAt"),
                unread = json.optInt("unread"),
            )
            lastSequenceByConversation[conversation.id] = json.optLong("lastMessageSequence")
            conversation
        }
    }

    override suspend fun messages(conversationId: String): List<Message> {
        if (!lastSequenceByConversation.containsKey(conversationId)) {
            conversations()
        }
        val latestSequence = lastSequenceByConversation[conversationId] ?: 0L
        // The current screen loads one bounded page. Start near the newest message
        // instead of showing the oldest 100 messages in long-running conversations.
        val after = (latestSequence - PAGE_SIZE).coerceAtLeast(0L)
        val path = "/messaging/conversations/$conversationId/messages?after=$after&limit=$PAGE_SIZE"
        val response = ok(Api.getAuthed(path, store))
        val arr = response.optJSONArray("messages") ?: JSONArray()
        val messages = (0 until arr.length()).map { index ->
            arr.getJSONObject(index).let { json ->
                ChatApiMapper.message(
                    id = json.getString("id"),
                    conversationId = json.optString("conversationId", conversationId).ifBlank { conversationId },
                    text = json.optString("text"),
                    mine = json.optBoolean("mine"),
                    sequence = json.optLong("sequence"),
                    createdAt = json.optString("createdAt"),
                    status = json.optString("status"),
                )
            }
        }

        val readThrough = messages.maxOfOrNull { it.sequence } ?: 0L
        if (readThrough > 0L) {
            // Message history should remain visible even if the read-cursor update fails.
            Api.postAuthed(
                "/messaging/conversations/$conversationId/read",
                JSONObject().put("sequence", readThrough),
                store,
            )
            lastSequenceByConversation[conversationId] = maxOf(latestSequence, readThrough)
        }
        return messages
    }

    override suspend fun send(conversationId: String, text: String): Message {
        val pendingKey = conversationId to text
        val clientMessageId = pendingClientIds.getOrPut(pendingKey) { UUID.randomUUID().toString() }
        val body = JSONObject()
            .put("clientMessageId", clientMessageId)
            .put("body", text)
        val response = ok(Api.postAuthed("/messaging/conversations/$conversationId/messages", body, store))
        val json = response.optJSONObject("message") ?: throw ChatException("پاسخ سرور نامعتبر بود.")
        val message = ChatApiMapper.message(
            id = json.getString("id"),
            conversationId = json.optString("conversationId", conversationId).ifBlank { conversationId },
            text = json.optString("text"),
            mine = json.optBoolean("mine"),
            sequence = json.optLong("sequence"),
            createdAt = json.optString("createdAt"),
            status = json.optString("status"),
        )
        pendingClientIds.remove(pendingKey)
        if (message.sequence > 0L) {
            lastSequenceByConversation[conversationId] = maxOf(
                lastSequenceByConversation[conversationId] ?: 0L,
                message.sequence,
            )
        }
        return message
    }

    private fun ok(result: ApiResult): JSONObject = when (result) {
        is ApiResult.Ok -> result.json
        is ApiResult.Fail -> throw ChatException(result.message)
    }

    private companion object {
        const val PAGE_SIZE = 100L
    }
}
