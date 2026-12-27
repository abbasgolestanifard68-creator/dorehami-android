package ir.dorehami.app.net

import java.net.URL

/** Resolves API URLs only for an explicitly configured HTTPS host. */
internal object ApiEndpointPolicy {
    fun resolve(baseUrl: String, path: String): URL? {
        val base = baseUrl.trim().trimEnd('/')
        if (base.isBlank() || !path.startsWith("/") || path.contains("..")) return null
        return runCatching {
            URL(base + "/v1" + path).also { url ->
                require(url.protocol.equals("https", ignoreCase = true))
                require(url.host.isNotBlank())
                require(url.userInfo == null)
                require(url.path.isNullOrEmpty() || url.path == "/")
                require(url.query == null && url.ref == null)
                require(url.port == -1 || url.port in 1..65535)
            }
        }.getOrNull()
    }
}
