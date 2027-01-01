package ir.dorehami.app.chat

/**
 * Selects a chat data source without allowing the debug sample repository into
 * a non-debug build. The live API remains separately gated until staging E2E.
 */
internal fun selectChatRepository(
    isDebugBuild: Boolean,
    useFakeChat: Boolean,
    useChatApi: Boolean,
    fakeRepository: ChatRepository,
    apiRepository: ChatRepository,
    unavailableRepository: ChatRepository,
): ChatRepository = when {
    isDebugBuild && useFakeChat -> fakeRepository
    useChatApi -> apiRepository
    else -> unavailableRepository
}
