package ir.dorehami.app.ui

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class StoryFeedApiMapperTest {
    @Test fun mapsGroupedServerEntriesAndValidatesImageMediaTypes() {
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

        val page = parseStoryFeedResponse(response)
        assertEquals(listOf("story-1", "story-2"), page?.entries?.map { it.storyId })
        assertEquals(listOf("owner-1", "owner-1"), page?.entries?.map { it.ownerId })
        assertEquals(listOf(false, true), page?.entries?.map { it.viewedByMe })
        assertEquals(listOf(1000L, 2000L), page?.entries?.map { it.publishedAtEpochMillis })
        assertEquals(listOf("image/jpeg", "image/png"), page?.entries?.map { it.mediaType })
        assertNull(page?.nextCursor)
    }

    @Test fun preservesOpaqueNextCursorWithoutInterpretingIt() {
        val response = JSONObject("""{"items":[],"nextCursor":"eyJzbmFwc2hvdCI6Im9wYXF1ZSJ9.signature"}""")
        val page = parseStoryFeedResponse(response)
        assertEquals(emptyList<StoryFeedEntry>(), page?.entries)
        assertEquals("eyJzbmFwc2hvdCI6Im9wYXF1ZSJ9.signature", page?.nextCursor)
    }

    @Test fun emptyItemsIsAValidEmptyFeed() {
        assertEquals(StoryFeedPage(emptyList(), null), parseStoryFeedResponse(JSONObject("""{"items":[],"nextCursor":null}""")))
    }

    @Test fun missingFieldsAndInvalidLifetimeAreRejected() {
        assertNull(parseStoryFeedResponse(JSONObject("""{"items":[{"ownerId":"o"}],"nextCursor":null}""")))
        assertNull(
            parseStoryFeedResponse(
                JSONObject(
                    """{"items":[{"ownerId":"o","ownerDisplayName":"نام","stories":[{"id":"s","publishedAtMs":10,"expiresAtMs":10,"mediaType":"image/jpeg","viewedByMe":false}]}],"nextCursor":null}"""
                )
            )
        )
    }

    @Test fun unsupportedOrMissingMediaTypeIsRejected() {
        val unsupported = JSONObject(
            """{"items":[{"ownerId":"o","ownerDisplayName":"نام","stories":[{"id":"s","publishedAtMs":10,"expiresAtMs":20,"mediaType":"video/mp4","viewedByMe":false}]}],"nextCursor":null}"""
        )
        val missing = JSONObject(
            """{"items":[{"ownerId":"o","ownerDisplayName":"نام","stories":[{"id":"s","publishedAtMs":10,"expiresAtMs":20,"viewedByMe":false}]}],"nextCursor":null}"""
        )
        assertNull(parseStoryFeedResponse(unsupported))
        assertNull(parseStoryFeedResponse(missing))
    }

    @Test fun malformedTopLevelPayloadIsRejected() {
        assertNull(parseStoryFeedResponse(JSONObject("""{"data":[]}""")))
    }
}
