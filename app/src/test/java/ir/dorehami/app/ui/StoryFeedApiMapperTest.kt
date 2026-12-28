package ir.dorehami.app.ui

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class StoryFeedApiMapperTest {
    @Test fun mapsGroupedServerEntriesWithoutInventingData() {
        val response = JSONObject(
            """
            {
              "items": [
                {
                  "ownerId": "owner-1",
                  "ownerDisplayName": "آرمان",
                  "stories": [
                    {
                      "id": "story-1",
                      "publishedAtMs": 1000,
                      "expiresAtMs": 86500000,
                      "mediaType": "image/jpeg",
                      "viewedByMe": false
                    },
                    {
                      "id": "story-2",
                      "publishedAtMs": 2000,
                      "expiresAtMs": 86502000,
                      "mediaType": "image/png",
                      "viewedByMe": true
                    }
                  ]
                }
              ],
              "nextCursor": null
            }
            """.trimIndent()
        )

        val entries = parseStoryFeedResponse(response)
        assertEquals(listOf("story-1", "story-2"), entries?.map { it.storyId })
        assertEquals(listOf("owner-1", "owner-1"), entries?.map { it.ownerId })
        assertEquals(listOf(false, true), entries?.map { it.viewedByMe })
        assertEquals(listOf(1000L, 2000L), entries?.map { it.publishedAtEpochMillis })
    }

    @Test fun emptyItemsIsAValidEmptyFeed() {
        assertEquals(emptyList<StoryFeedEntry>(), parseStoryFeedResponse(JSONObject("""{"items":[]}""")))
    }

    @Test fun missingFieldsAndInvalidLifetimeAreRejected() {
        assertNull(parseStoryFeedResponse(JSONObject("""{"items":[{"ownerId":"o"}]}""")))
        assertNull(
            parseStoryFeedResponse(
                JSONObject(
                    """{"items":[{"ownerId":"o","ownerDisplayName":"نام","stories":[{"id":"s","publishedAtMs":10,"expiresAtMs":10,"viewedByMe":false}]}]}"""
                )
            )
        )
    }

    @Test fun malformedTopLevelPayloadIsRejected() {
        assertNull(parseStoryFeedResponse(JSONObject("""{"data":[]}""")))
    }
}
