package ir.dorehami.app.chat

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class ChatApiMapperTest {
    @Test fun conversationMapsServerFieldsAndIsoTimestamp() {
        val timestamp = "2026-12-26T17:00:00Z"
        val mapped = ChatApiMapper.conversation(
            id = "conversation-1",
            title = "دوست دورهمی",
            lastMessage = "سلام",
            lastMessageAt = timestamp,
            unread = 3,
        )
        assertEquals("دوست دورهمی", mapped.title)
        assertEquals("سلام", mapped.lastMessage)
        assertEquals(Instant.parse(timestamp).toEpochMilli(), mapped.timeMillis)
        assertEquals(3, mapped.unread)
        assertEquals(ConversationKind.DIRECT, mapped.kind)
    }

    @Test fun messageMapsTextMineSequenceAndIsoTimestamp() {
        val timestamp = "2026-12-26T17:01:00Z"
        val mapped = ChatApiMapper.message(
            id = "message-1",
            conversationId = "conversation-1",
            text = "سلام",
            mine = true,
            sequence = 9L,
            createdAt = timestamp,
            status = "",
        )
        assertEquals("conversation-1", mapped.conversationId)
        assertEquals("سلام", mapped.text)
        assertTrue(mapped.mine)
        assertEquals(9L, mapped.sequence)
        assertEquals(Instant.parse(timestamp).toEpochMilli(), mapped.timeMillis)
        assertEquals(MessageStatus.SENT, mapped.status)
    }

    @Test fun invalidTimestampAndMissingMineUseSafeDefaults() {
        val mapped = ChatApiMapper.message(
            id = "message-2",
            conversationId = "conversation-2",
            text = "سلام",
            mine = false,
            sequence = 0L,
            createdAt = "not-a-date",
            status = "",
        )
        assertEquals("conversation-2", mapped.conversationId)
        assertEquals(0L, mapped.timeMillis)
        assertFalse(mapped.mine)
    }
}
