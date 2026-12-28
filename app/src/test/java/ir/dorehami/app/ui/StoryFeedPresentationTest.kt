package ir.dorehami.app.ui

import org.junit.Assert.assertEquals
import org.junit.Test

class StoryFeedPresentationTest {
    private fun entry(id: String, owner: String, name: String) = StoryFeedEntry(
        storyId = id,
        ownerId = owner,
        ownerDisplayName = name,
        publishedAtEpochMillis = 10L,
        expiresAtEpochMillis = 86_400_010L,
        mediaType = "image/jpeg",
        viewedByMe = false,
    )

    @Test fun groupsByFirstOwnerAppearanceAndPreservesStoryOrder() {
        val result = groupStoryFeed(listOf(
            entry("a1", "a", "آرمان"),
            entry("b1", "b", "بهار"),
            entry("a2", "a", "نام متفاوت"),
        ))
        assertEquals(listOf("a", "b"), result.map { it.ownerId })
        assertEquals(listOf("a1", "a2"), result.first().stories.map { it.storyId })
        assertEquals("آرمان", result.first().ownerDisplayName)
        assertEquals(listOf("b1"), result.last().stories.map { it.storyId })
    }

    @Test fun emptyFeedProducesNoGroups() {
        assertEquals(emptyList<StoryOwnerGroup>(), groupStoryFeed(emptyList()))
    }
}
