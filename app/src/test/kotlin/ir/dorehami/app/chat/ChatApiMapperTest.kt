package ir.dorehami.app.chat

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class ChatApiMapperTest {
    @Test fun conversationMapsServerFieldsAndIsoTimestamp() {
        val timestamp = "2026-12-26T17:00:00Z"
        val json = JSONObject()
            .put("id", "00000000-0000-4000-8000-000000000001")
            .put("title", "دوست دورهمی")
            .put("lastMessage", "سلام")
            .put("lastMessageAt", timestamp)
            .put("lastMessageSequence", 24)
            .put("unread", 3)

        val mapped = ChatApiMapper.conversation(json)
        assertEquals("دوست دورهمی", mapped.title)
        assertEquals("سلام", mapped.lastMessage)
        assertEquals(Instant.parse(timestamp).toEpochMilli(), mapped.timeMillis)
        assertEquals(3, mapped.unread)
        assertEquals(ConversationKind.DIRECT, mapped.kind)
        assertEquals(24L, ChatApiMapper.lastMessageSequence(json))
    }

    @Test fun messageMapsTextMineSequenceAndIsoTimestamp() {
        val timestamp = "2026-12-26T17:01:00Z"
        val json = JSONObject()
            .put("id", "message-1")
            .put("conversationId", "conversation-1")
            .put("senderUserId", "user-1")
            .put("sequence", 9)
            .put("text", "سلام")
            .put("mine", true)
            .put("createdAt", timestamp)

        val mapped = ChatApiMapper.message(json, "fallback")
        assertEquals("conversation-1", mapped.conversationId)
        assertEquals("سلام", mapped.text)
        assertTrue(mapped.mine)
        assertEquals(9L, mapped.sequence)
        assertEquals(Instant.parse(timestamp).toEpochMilli(), mapped.timeMillis)
        assertEquals(MessageStatus.SENT, mapped.status)
    }

    @Test fun invalidTimestampAndMissingMineUseSafeDefaults() {
        val json = JSONObject()
            .put("id", "message-2")
            .put("text", "سلام")
            .put("createdAt", "not-a-date")

        val mapped = ChatApiMapper.message(json, "conversation-2")
        assertEquals("conversation-2", mapped.conversationId)
        assertEquals(0L, mapped.timeMillis)
        assertFalse(mapped.mine)
    }
}
