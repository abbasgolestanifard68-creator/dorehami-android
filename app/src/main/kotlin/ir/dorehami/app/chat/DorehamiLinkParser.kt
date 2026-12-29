package ir.dorehami.app.chat

import java.net.URI

/**
 * A strictly allow-listed Dorehami deep link.
 *
 * Parsing is intentionally separate from navigation: callers must still ask the
 * backend to authorize access to the referenced profile, invite, group or channel.
 */
sealed interface DorehamiLink {
    data class Profile(val username: String) : DorehamiLink
    data class Invite(val token: String) : DorehamiLink
    data class Group(val id: String) : DorehamiLink
    data class Channel(val id: String) : DorehamiLink
}

object DorehamiLinkParser {
    private val usernamePattern = Regex("^[A-Za-z0-9._-]{1,64}$")
    private val opaqueIdPattern = Regex("^[A-Za-z0-9_-]{16,128}$")

    /**
     * Accepts only:
     * dorehami://profile/{username}
     * dorehami://invite/{opaque-token}
     * dorehami://group/{opaque-id}
     * dorehami://channel/{opaque-id}
     *
     * External schemes, query/fragment data, ports, user-info, encoded paths,
     * extra path segments and malformed identifiers are rejected.
     */
    fun parse(raw: String): DorehamiLink? {
        if (raw.isBlank() || raw != raw.trim() || raw.any(Char::isWhitespace)) return null

        val uri = try {
            URI(raw)
        } catch (_: Exception) {
            return null
        }

        if (!uri.scheme.equals("dorehami", ignoreCase = true)) return null
        if (uri.rawUserInfo != null || uri.port != -1) return null
        if (uri.rawQuery != null || uri.rawFragment != null) return null
        if (uri.rawAuthority == null || uri.host == null) return null

        val kind = uri.host.lowercase()
        val path = uri.rawPath ?: return null
        if (!path.startsWith("/") || path.length < 2) return null
        val identifier = path.substring(1)

        // No percent-encoding or additional path segments: avoid alternate
        // encodings, traversal and ambiguous normalization.
        if (identifier.contains('%') || identifier.contains('/') || identifier.contains('\\')) return null

        return when (kind) {
            "profile" -> if (usernamePattern.matches(identifier)) DorehamiLink.Profile(identifier) else null
            "invite" -> if (opaqueIdPattern.matches(identifier)) DorehamiLink.Invite(identifier) else null
            "group" -> if (opaqueIdPattern.matches(identifier)) DorehamiLink.Group(identifier) else null
            "channel" -> if (opaqueIdPattern.matches(identifier)) DorehamiLink.Channel(identifier) else null
            else -> null
        }
    }
}
