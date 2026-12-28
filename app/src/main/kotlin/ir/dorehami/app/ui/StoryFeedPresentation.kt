package ir.dorehami.app.ui

data class StoryOwnerGroup(
    val ownerId: String,
    val ownerDisplayName: String,
    val stories: List<StoryFeedEntry>,
)

/** Groups server-ordered entries by owner while preserving first-owner and per-owner order. */
fun groupStoryFeed(entries: List<StoryFeedEntry>): List<StoryOwnerGroup> {
    val grouped = LinkedHashMap<String, MutableList<StoryFeedEntry>>()
    val names = HashMap<String, String>()
    for (entry in entries) {
        grouped.getOrPut(entry.ownerId) { mutableListOf() }.add(entry)
        names.putIfAbsent(entry.ownerId, entry.ownerDisplayName)
    }
    return grouped.map { (ownerId, stories) ->
        StoryOwnerGroup(ownerId, names[ownerId].orEmpty(), stories.toList())
    }
}
