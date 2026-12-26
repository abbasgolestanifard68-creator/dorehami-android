package ir.dorehami.app.chat

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class DorehamiLinkParserTest {
    @Test
    fun parsesAllSupportedInternalLinkKinds() {
        assertEquals(
            DorehamiLink.Profile("abbas_1"),
            DorehamiLinkParser.parse("dorehami://profile/abbas_1"),
        )
        assertEquals(
            DorehamiLink.Invite("invite_token_123456"),
            DorehamiLinkParser.parse("dorehami://invite/invite_token_123456"),
        )
        assertEquals(
            DorehamiLink.Group("group_identifier_123"),
            DorehamiLinkParser.parse("dorehami://group/group_identifier_123"),
        )
        assertEquals(
            DorehamiLink.Channel("channel_identifier_123"),
            DorehamiLinkParser.parse("dorehami://channel/channel_identifier_123"),
        )
    }

    @Test
    fun rejectsExternalAndUnknownSchemesOrHosts() {
        assertNull(DorehamiLinkParser.parse("https://example.com"))
        assertNull(DorehamiLinkParser.parse("http://dorehami/profile/abbas"))
        assertNull(DorehamiLinkParser.parse("javascript://profile/abbas"))
        assertNull(DorehamiLinkParser.parse("dorehami://settings/anything"))
    }

    @Test
    fun rejectsAmbiguousOrHostileUriComponents() {
        assertNull(DorehamiLinkParser.parse("dorehami://profile/abbas?next=https://example.com"))
        assertNull(DorehamiLinkParser.parse("dorehami://profile/abbas#fragment"))
        assertNull(DorehamiLinkParser.parse("dorehami://profile/abbas/extra"))
        assertNull(DorehamiLinkParser.parse("dorehami://profile/%2e%2e"))
        assertNull(DorehamiLinkParser.parse("dorehami://profile/../admin"))
        assertNull(DorehamiLinkParser.parse("dorehami://user@profile/abbas"))
        assertNull(DorehamiLinkParser.parse("dorehami://profile:443/abbas"))
        assertNull(DorehamiLinkParser.parse(" dorehami://profile/abbas"))
    }

    @Test
    fun enforcesIdentifierFormats() {
        assertNull(DorehamiLinkParser.parse("dorehami://profile/"))
        assertNull(DorehamiLinkParser.parse("dorehami://profile/a b"))
        assertNull(DorehamiLinkParser.parse("dorehami://invite/short"))
        assertNull(DorehamiLinkParser.parse("dorehami://group/short"))
        assertNull(DorehamiLinkParser.parse("dorehami://channel/short"))
    }
}
