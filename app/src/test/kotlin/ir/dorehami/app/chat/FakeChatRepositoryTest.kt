package ir.dorehami.app.chat

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class FakeChatRepositoryTest {
    @Test fun sendAppendsMessageAndUpdatesConversation() = runBlocking {
        val repo = FakeChatRepository()
        val before = repo.messages("1").size
        val sent = repo.send("1", "سلام")
        val after = repo.messages("1")
        assertEquals(before + 1, after.size)
        assertEquals(sent.id, after.last().id)
        assertTrue(after.last().mine)
        val conv = repo.conversations().first { it.id == "1" }
        assertEquals("سلام", conv.lastMessage)
        assertEquals("1", repo.conversations().first().id)
    }


    @Test fun failedSendKeepsOriginalDraftAndReadableError() = runBlocking {
        val repository = object : ChatRepository {
            override suspend fun conversations() = emptyList<Conversation>()
            override suspend fun messages(conversationId: String) = emptyList<Message>()
            override suspend fun send(conversationId: String, text: String): Message {
                throw ChatException("شبکه در دسترس نیست.")
            }
        }

        val draft = "  پیام مهم من  "
        val result = trySendChatMessage(repository, "conversation-1", draft)
        assertTrue(result is ChatSendResult.Failed)
        result as ChatSendResult.Failed
        assertEquals(draft, result.draft)
        assertEquals("شبکه در دسترس نیست.", result.reason)
    }

    @Test fun sendResultTrimsTextOnSuccess() = runBlocking {
        var sentText = ""
        val repository = object : ChatRepository {
            override suspend fun conversations() = emptyList<Conversation>()
            override suspend fun messages(conversationId: String) = emptyList<Message>()
            override suspend fun send(conversationId: String, text: String): Message {
                sentText = text
                return Message("m1", conversationId, text, true, 123L)
            }
        }

        val result = trySendChatMessage(repository, "conversation-1", "  سلام  ")
        assertTrue(result is ChatSendResult.Sent)
        assertEquals("سلام", sentText)
        assertEquals("سلام", (result as ChatSendResult.Sent).message.text)
    }

    @Test fun blankSendDoesNotCallRepository() = runBlocking {
        var called = false
        val repository = object : ChatRepository {
            override suspend fun conversations() = emptyList<Conversation>()
            override suspend fun messages(conversationId: String) = emptyList<Message>()
            override suspend fun send(conversationId: String, text: String): Message {
                called = true
                throw AssertionError("must not send blank messages")
            }
        }

        val result = trySendChatMessage(repository, "conversation-1", "   ")
        assertTrue(result is ChatSendResult.Empty)
        assertEquals(false, called)
    }

}
