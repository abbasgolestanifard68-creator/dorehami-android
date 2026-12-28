package ir.dorehami.app.ui

/** A real server-provided story summary; never construct placeholder cards as data. */
data class StoryFeedEntry(
    val storyId: String,
    val ownerId: String,
    val ownerDisplayName: String,
    val publishedAtEpochMillis: Long,
    val expiresAtEpochMillis: Long,
    val viewedByMe: Boolean,
)

sealed interface StoryFeedUiState {
    data object Loading : StoryFeedUiState
    data object Empty : StoryFeedUiState
    data class Content(val entries: List<StoryFeedEntry>) : StoryFeedUiState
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
