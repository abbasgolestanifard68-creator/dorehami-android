package ir.dorehami.app.net

import java.net.URI
import java.net.URL

/** Resolves API URLs only for an explicitly configured HTTPS origin. */
internal object ApiEndpointPolicy {
    fun resolve(baseUrl: String, path: String): URL? {
        val base = baseUrl.trim()
        if (base.isBlank() || !path.startsWith("/")) return null
        if (path.contains('\\') || path.contains('#')) return null
        if (path.any { it.isISOControl() }) return null

        return runCatching {
            val origin = URI(base)
            require(origin.isAbsolute && origin.scheme.equals("https", ignoreCase = true))
            require(!origin.isOpaque)
            require(!origin.host.isNullOrBlank())
            require(origin.rawUserInfo == null)
            require(origin.rawPath.isNullOrEmpty() || origin.rawPath == "/")
            require(origin.rawQuery == null && origin.rawFragment == null)
            require(origin.port == -1 || origin.port in 1..65535)

            val relative = URI(path)
            require(!relative.isAbsolute && relative.rawAuthority == null)
            require(relative.rawPath.startsWith("/"))
            require(relative.rawFragment == null)
            require(relative.rawPath.split('/').none { it == "." || it == ".." })
            require(!Regex("(?i)%2e|%2f|%5c").containsMatchIn(relative.rawPath))

            val authority = origin.rawAuthority
            require(!authority.isNullOrBlank())
            val query = relative.rawQuery?.let { "?$it" } ?: ""
            URL("\${origin.scheme}://\${authority}/v1\${relative.rawPath}\${query}")
        }.getOrNull()
    }
}
