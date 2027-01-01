package ir.dorehami.app.chat

import org.junit.Assert.assertSame
import org.junit.Test

class ChatRepositoryFactoryTest {
    private val fake = FakeChatRepository()
    private val api = UnavailableChatRepository("api-test")
    private val unavailable = UnavailableChatRepository("disabled-test")

    @Test fun debugBuildUsesSampleOnlyWhenDebugFlagIsEnabled() {
        assertSame(fake, selectChatRepository(true, true, false, fake, api, unavailable))
        assertSame(unavailable, selectChatRepository(true, false, false, fake, api, unavailable))
    }

    @Test fun releaseBuildNeverUsesSampleRepository() {
        assertSame(unavailable, selectChatRepository(false, true, false, fake, api, unavailable))
    }

    @Test fun liveApiRequiresItsSeparateExplicitGate() {
        assertSame(api, selectChatRepository(false, true, true, fake, api, unavailable))
        assertSame(api, selectChatRepository(true, false, true, fake, api, unavailable))
    }
}
