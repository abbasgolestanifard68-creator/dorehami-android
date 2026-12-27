package ir.dorehami.app.net

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ApiEndpointPolicyTest {
    @Test fun emptyHostRejectedUntilStagingApproved() {
        assertNull(ApiEndpointPolicy.resolve("", "/auth/login"))
        assertNull(ApiEndpointPolicy.resolve("   ", "/auth/login"))
    }

    @Test fun httpsHostResolvesWithVersionPrefix() {
        assertEquals("https://staging.example.test/v1/auth/login", ApiEndpointPolicy.resolve("https://staging.example.test/", "/auth/login")?.toString())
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
    }
}
