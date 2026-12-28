package ir.dorehami.app.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotSame
import org.junit.Test

class StoryFeedUiStateTest {
    private val sample = StoryFeedEntry(
        storyId = "story-1",
        ownerId = "owner-1",
        ownerDisplayName = "دوست",
        publishedAtEpochMillis = 100L,
        expiresAtEpochMillis = 86_400_100L,
        mediaType = "image/jpeg",
        viewedByMe = false,
    )

    @Test fun loadingTakesPrecedenceOverPreviousDataAndError() {
        assertEquals(StoryFeedUiState.Loading, storyFeedUiState(true, listOf(sample), true))
    }

    @Test fun emptyResponseIsAnHonestEmptyState() {
        assertEquals(StoryFeedUiState.Empty, storyFeedUiState(false, emptyList(), false))
    }

    @Test fun failureOrMissingResponseIsUnavailable() {
        assertEquals(StoryFeedUiState.Unavailable, storyFeedUiState(false, null, false))
        assertEquals(StoryFeedUiState.Unavailable, storyFeedUiState(false, listOf(sample), true))
    }

    @Test fun contentCopiesTheListAndPreservesServerEntries() {
        val source = mutableListOf(sample)
        val state = storyFeedUiState(false, source, false) as StoryFeedUiState.Content
        source.clear()
        assertEquals(listOf(sample), state.entries)
        assertNotSame(source, state.entries)
    }
}


    @Test fun pageStatePreservesOpaqueCursorForLoadMore() {
        val page = StoryFeedPage(listOf(sample), "opaque-next-cursor")
        val state = storyFeedPageUiState(false, page, false) as StoryFeedUiState.Content
        assertEquals(listOf(sample), state.entries)
        assertEquals("opaque-next-cursor", state.nextCursor)
    }
