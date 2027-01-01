package ir.dorehami.app.net

import ir.dorehami.app.Config
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ApiEndpointPolicyTest {
    @Test fun appNetworkFeaturesRemainGatedUntilStagingApproval() {
        assertEquals("", Config.API_BASE)
        assertEquals(true, Config.USE_FAKE_CHAT)
        assertEquals(false, Config.USE_FRIENDS_API)
    }

    @Test fun emptyHostRejectedUntilStagingApproved() {
        assertNull(ApiEndpointPolicy.resolve("", "/auth/login"))
        assertNull(ApiEndpointPolicy.resolve("   ", "/auth/login"))
    }

    @Test fun httpsHostResolvesWithVersionPrefix() {
        assertEquals("https://staging.example.test/v1/auth/login", ApiEndpointPolicy.resolve("https://staging.example.test/", "/auth/login")?.toString())
    }

    @Test fun safeQueryParametersArePreserved() {
        assertEquals(
            "https://staging.example.test/v1/friends/search?value=friend_1",
            ApiEndpointPolicy.resolve("https://staging.example.test", "/friends/search?value=friend_1")?.toString(),
        )
    }

    @Test fun plainHttpRejected() {
        assertNull(ApiEndpointPolicy.resolve("http://staging.example.test", "/auth/login"))
    }

    @Test fun embeddedCredentialsRejected() {
        assertNull(ApiEndpointPolicy.resolve("https://user:pass@staging.example.test", "/auth/login"))
    }

    @Test fun baseUrlMustBeOriginOnly() {
        assertNull(ApiEndpointPolicy.resolve("https://staging.example.test/api", "/auth/login"))
        assertNull(ApiEndpointPolicy.resolve("https://staging.example.test?x=1", "/auth/login"))
        assertNull(ApiEndpointPolicy.resolve("https://staging.example.test/#fragment", "/auth/login"))
    }

    @Test fun unsafePathsRejected() {
        assertNull(ApiEndpointPolicy.resolve("https://staging.example.test", "auth/login"))
        assertNull(ApiEndpointPolicy.resolve("https://staging.example.test", "/../admin"))
        assertNull(ApiEndpointPolicy.resolve("https://staging.example.test", "/%2e%2e/admin"))
    }
}
