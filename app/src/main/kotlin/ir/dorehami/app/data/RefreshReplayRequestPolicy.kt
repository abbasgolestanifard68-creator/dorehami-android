package ir.dorehami.app.data

data class PendingRefreshReplayRequest(
    val refreshToken: String,
    val idempotencyKey: String
)

object RefreshReplayRequestPolicy {
    private val keyPattern = Regex("^[A-Za-z0-9_-]{43,128}$")

    fun isValidIdempotencyKey(value: String): Boolean = keyPattern.matches(value)

    fun resolve(
        existing: PendingRefreshReplayRequest?,
        currentRefreshToken: String,
        newIdempotencyKey: String?
    ): PendingRefreshReplayRequest? {
        if (existing != null && existing.refreshToken == currentRefreshToken) {
            return existing.takeIf { isValidIdempotencyKey(it.idempotencyKey) }
        }
        val key = newIdempotencyKey?.takeIf(::isValidIdempotencyKey) ?: return null
        return PendingRefreshReplayRequest(currentRefreshToken, key)
    }

    fun shouldClear(
        pending: PendingRefreshReplayRequest?,
        expectedRefreshToken: String
    ): Boolean = pending?.refreshToken == expectedRefreshToken

    fun shouldClearSession(
        currentRefreshToken: String?,
        expectedRefreshToken: String
    ): Boolean = currentRefreshToken != null && currentRefreshToken == expectedRefreshToken
}
