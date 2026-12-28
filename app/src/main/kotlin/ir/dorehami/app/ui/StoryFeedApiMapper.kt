package ir.dorehami.app.ui

import org.json.JSONArray
import org.json.JSONObject

/**
 * Parses the documented GET /v1/stories/feed response.
 * Returns null for malformed or incomplete payloads so callers can show Unavailable,
 * never synthetic or partially trusted story entries.
 */
fun parseStoryFeedResponse(json: JSONObject): List<StoryFeedEntry>? {
    return try {
        val groups = json.getJSONArray("items")
        val entries = mutableListOf<StoryFeedEntry>()
        for (groupIndex in 0 until groups.length()) {
            val group = groups.getJSONObject(groupIndex)
            val ownerId = group.getString("ownerId").takeIf { it.isNotBlank() } ?: return null
            val ownerName = group.getString("ownerDisplayName")
            val stories: JSONArray = group.getJSONArray("stories")
            for (storyIndex in 0 until stories.length()) {
                val story = stories.getJSONObject(storyIndex)
                val storyId = story.getString("id").takeIf { it.isNotBlank() } ?: return null
                val publishedAt = story.getLong("publishedAtMs")
                val expiresAt = story.getLong("expiresAtMs")
                if (expiresAt <= publishedAt) return null
                entries += StoryFeedEntry(
                    storyId = storyId,
                    ownerId = ownerId,
                    ownerDisplayName = ownerName,
                    publishedAtEpochMillis = publishedAt,
                    expiresAtEpochMillis = expiresAt,
                    viewedByMe = story.getBoolean("viewedByMe"),
                )
            }
        }
        entries
    } catch (_: Exception) {
        null
    }
}
