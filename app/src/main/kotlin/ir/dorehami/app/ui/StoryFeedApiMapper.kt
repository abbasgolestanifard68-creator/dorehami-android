package ir.dorehami.app.ui

import org.json.JSONArray
import org.json.JSONObject

private val allowedStoryMediaTypes = setOf("image/jpeg", "image/png", "image/webp")

/**
 * Parses GET /v1/stories/feed.
 * Rejects malformed pages and unsupported media types; never fabricates partial data.
 */
fun parseStoryFeedResponse(json: JSONObject): StoryFeedPage? {
    return try {
        if (!json.has("nextCursor")) return null
        val groups = json.getJSONArray("items")
        val nextCursor = when (val rawCursor = json.opt("nextCursor")) {
            JSONObject.NULL -> null
            is String -> rawCursor.takeIf { it.isNotBlank() && it.length <= 512 } ?: return null
            else -> return null
        }
        val entries = mutableListOf<StoryFeedEntry>()
        for (groupIndex in 0 until groups.length()) {
            val group = groups.getJSONObject(groupIndex)
            val ownerId = group.getString("ownerId").takeIf { it.isNotBlank() } ?: return null
            val ownerName = group.getString("ownerDisplayName").takeIf { it.isNotBlank() } ?: return null
            val stories: JSONArray = group.getJSONArray("stories")
            for (storyIndex in 0 until stories.length()) {
                val story = stories.getJSONObject(storyIndex)
                val storyId = story.getString("id").takeIf { it.isNotBlank() } ?: return null
                val publishedAt = story.getLong("publishedAtMs")
                val expiresAt = story.getLong("expiresAtMs")
                val mediaType = story.getString("mediaType")
                if (expiresAt <= publishedAt || publishedAt < 0 || !allowedStoryMediaTypes.contains(mediaType)) return null
                entries += StoryFeedEntry(
                    storyId = storyId,
                    ownerId = ownerId,
                    ownerDisplayName = ownerName,
                    publishedAtEpochMillis = publishedAt,
                    expiresAtEpochMillis = expiresAt,
                    mediaType = mediaType,
                    viewedByMe = story.getBoolean("viewedByMe"),
                )
            }
        }
        StoryFeedPage(entries = entries, nextCursor = nextCursor)
    } catch (_: Exception) {
        null
    }
}
