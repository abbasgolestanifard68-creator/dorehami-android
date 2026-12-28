package ir.dorehami.app.ui

/** A real server-provided story summary; never construct placeholder cards as data. */
data class StoryFeedEntry(
    val storyId: String,
    val ownerId: String,
    val ownerDisplayName: String,
    val publishedAtEpochMillis: Long,
    val expiresAtEpochMillis: Long,
    val mediaType: String,
    val viewedByMe: Boolean,
)

/** One server page. The cursor is opaque and must be sent back unchanged. */
data class StoryFeedPage(
    val entries: List<StoryFeedEntry>,
    val nextCursor: String?,
)

sealed interface StoryFeedUiState {
    data object Loading : StoryFeedUiState
    data object Empty : StoryFeedUiState
    data class Content(val entries: List<StoryFeedEntry>, val nextCursor: String? = null) : StoryFeedUiState
    data object Unavailable : StoryFeedUiState
}

/** Maps a completed response to honest UI state; an empty response is not a fake story. */
fun storyFeedUiState(
    isLoading: Boolean,
    entries: List<StoryFeedEntry>?,
    hasError: Boolean,
): StoryFeedUiState = when {
    isLoading -> StoryFeedUiState.Loading
    hasError || entries == null -> StoryFeedUiState.Unavailable
    entries.isEmpty() -> StoryFeedUiState.Empty
    else -> StoryFeedUiState.Content(entries.toList())
}

/** Preserves the server cursor for a future "load more" action. */
fun storyFeedPageUiState(
    isLoading: Boolean,
    page: StoryFeedPage?,
    hasError: Boolean,
): StoryFeedUiState = when {
    isLoading -> StoryFeedUiState.Loading
    hasError || page == null -> StoryFeedUiState.Unavailable
    page.entries.isEmpty() -> StoryFeedUiState.Empty
    else -> StoryFeedUiState.Content(page.entries.toList(), page.nextCursor)
}
