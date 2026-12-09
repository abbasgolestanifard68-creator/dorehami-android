package ir.dorehami.app.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RefreshReplayRequestPolicyTest {
    @Test
    fun sameRefreshTokenReusesExistingKey() {
        val existing = PendingRefreshReplayRequest("old-token", "a".repeat(43))
        assertEquals(
            existing,
            RefreshReplayRequestPolicy.resolve(existing, "old-token", "b".repeat(43))
        )
    }

    @Test
    fun changedRefreshTokenCreatesNewRequestIdentity() {
        val existing = PendingRefreshReplayRequest("old-token", "a".repeat(43))
        assertEquals(
            PendingRefreshReplayRequest("new-token", "b".repeat(43)),
            RefreshReplayRequestPolicy.resolve(existing, "new-token", "b".repeat(43))
        )
    }

    @Test
    fun malformedKeysFailClosed() {
        assertNull(RefreshReplayRequestPolicy.resolve(null, "token", "short"))
        assertNull(
            RefreshReplayRequestPolicy.resolve(
                PendingRefreshReplayRequest("token", "short"),
                "token",
                "b".repeat(43)
            )
        )
        assertFalse(RefreshReplayRequestPolicy.isValidIdempotencyKey("a".repeat(43) + "="))
        assertTrue(RefreshReplayRequestPolicy.isValidIdempotencyKey("a".repeat(43)))
    }

    @Test
    fun staleRefreshFailureCannotClearANewerSession() {
        assertFalse(RefreshReplayRequestPolicy.shouldClearSession("new-login-token", "old-refresh-token"))
        assertTrue(RefreshReplayRequestPolicy.shouldClearSession("old-refresh-token", "old-refresh-token"))
        assertFalse(RefreshReplayRequestPolicy.shouldClearSession(null, "old-refresh-token"))
    }

    @Test
    fun pendingKeyIsClearedOnlyForItsOriginalRefreshToken() {
        val pending = PendingRefreshReplayRequest("old-token", "a".repeat(43))
        assertTrue(RefreshReplayRequestPolicy.shouldClear(pending, "old-token"))
        assertFalse(RefreshReplayRequestPolicy.shouldClear(pending, "new-token"))
    }
}
