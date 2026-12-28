package ir.dorehami.app.stories

import ir.dorehami.app.data.SessionStore
import ir.dorehami.app.net.Api
import ir.dorehami.app.net.ApiResult
import org.json.JSONObject

data class StoryItem(
    val id: String,
    val mediaType: String,
    val publishedAtMs: Long,
    val expiresAtMs: Long,
    val viewedByMe: Boolean,
)

data class StoryOwnerGroup(
    val ownerId: String,
    val ownerDisplayName: String,
    val stories: List<StoryItem>,
)

data class StoryFeed(val groups: List<StoryOwnerGroup>, val nextCursor: String?)

data class StoryFeedPage(val groups: List<StoryOwnerGroup>, val nextCursor: String?, val error: ApiResult.Fail?)

class StoriesRepository(private val store: SessionStore) {
    suspend fun feed(cursor: String? = null): StoryFeedPage {
        val path = buildString {
            append("/stories/feed?limit=20")
            if (!cursor.isNullOrBlank()) append("&cursor=").append(java.net.URLEncoder.encode(cursor, "UTF-8"))
        }
        return when (val result = Api.getAuthed(path, store)) {
            is ApiResult.Fail -> StoryFeedPage(emptyList(), null, result)
            is ApiResult.Ok -> {
                val items = result.json.optJSONArray("items")
                val groups = buildList {
                    if (items != null) for (index in 0 until items.length()) {
                        val group = items.optJSONObject(index) ?: continue
                        val storiesJson = group.optJSONArray("stories")
                        val stories = buildList {
                            if (storiesJson != null) for (storyIndex in 0 until storiesJson.length()) {
                                val story = storiesJson.optJSONObject(storyIndex) ?: continue
                                add(
                                    StoryItem(
                                        id = story.optString("id"),
                                        mediaType = story.optString("mediaType"),
                                        publishedAtMs = story.optLong("publishedAtMs"),
                                        expiresAtMs = story.optLong("expiresAtMs"),
                                        viewedByMe = story.optBoolean("viewedByMe"),
                                    )
                                )
                            }
                        }
                        add(
                            StoryOwnerGroup(
                                ownerId = group.optString("ownerId"),
                                ownerDisplayName = group.optString("ownerDisplayName"),
                                stories = stories,
                            )
                        )
                    }
                }
                val nextCursor = result.json.optString("nextCursor").takeIf { it.isNotBlank() && it != "null" }
                StoryFeedPage(groups, nextCursor, null)
            }
        }
    }

    suspend fun uploadImage(bytes: ByteArray, mediaType: String): ApiResult {
        val intent = when (val result = Api.postAuthed(
            "/stories/uploads",
            JSONObject().put("mediaType", mediaType).put("sizeBytes", bytes.size),
            store,
        )) {
            is ApiResult.Fail -> return result
            is ApiResult.Ok -> result.json
        }
        val intentId = intent.optString("uploadIntentId")
        val url = intent.optString("uploadUrl")
        val headersJson = intent.optJSONObject("uploadHeaders") ?: JSONObject()
        if (intentId.isBlank() || url.isBlank()) return ApiResult.Fail("invalid_upload_intent", "پاسخ سرور برای آپلود معتبر نیست.")
        val headers = buildMap {
            val keys = headersJson.keys()
            while (keys.hasNext()) {
                val key = keys.next()
                put(key, headersJson.optString(key))
            }
        }
        when (val uploaded = Api.putBytes(url, bytes, mediaType, headers)) {
            is ApiResult.Fail -> return uploaded
            is ApiResult.Ok -> Unit
        }
        return Api.postAuthed("/stories/uploads/$intentId/complete", JSONObject(), store)
    }

    suspend fun mediaUrl(storyId: String): ApiResult = Api.getAuthed("/stories/$storyId/media", store)

    suspend fun deleteStory(storyId: String): ApiResult = Api.deleteAuthed("/stories/$storyId", store)
}
