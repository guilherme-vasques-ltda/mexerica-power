package ai.nuphos.android.mexerica

import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.ui.components.ExternalImageApprovals
import ai.nuphos.android.ui.components.MarkdownSegment
import ai.nuphos.android.ui.components.splitMarkdownSegments
import okhttp3.HttpUrl.Companion.toHttpUrl
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ExternalImagePolicyTest {
    private val server = listOf("https://api.example-server.test")
    private fun loads(url: String) = ExternalImagePolicy.autoLoads(url, server)

    @Test fun ourOwnServerLoadsOnItsOwn() {
        assertTrue(loads("https://api.example-server.test/files/a.png"))
        assertTrue(loads("https://API.Example-Server.test./files/a.png"))
        assertTrue(ExternalImagePolicy.autoLoads("${BackendOrigin.current}/files/a.png"))
    }

    @Test fun anotherSiteNeedsATap() {
        assertFalse(loads("https://example.com/pixel.png?d=secret"))
        assertFalse(loads("https://cdn.example-server.test/a.png"))
        assertFalse(loads("https://example-server.test/a.png"))
        assertFalse(loads("https://api.example-server.test:8443/a.png"))
        assertFalse(loads("https://api.example-server.test.evil.test/a.png"))
    }

    @Test fun lookAlikeAddressesAreNotOurServer() {
        assertFalse(loads("https://api.example-server.test@evil.test/a.png"))
        assertFalse(loads("https://api.example-server.test:pw@evil.test/a.png"))
        assertFalse(loads("https://evil.test/https://api.example-server.test/a.png"))
        assertFalse(loads("https://evil.test/?u=https://api.example-server.test/a.png"))
        assertFalse(loads("https://evil.test\\@api.example-server.test/a.png"))
    }

    @Test fun onlyHttpsLoads() {
        assertFalse(loads("http://api.example-server.test/a.png"))
        assertFalse(loads("file:///android_asset/connector-logos/x.png"))
        assertFalse(loads("content://media/external/images/1"))
        assertFalse(loads("data:image/png;base64,AAAA"))
        assertFalse(loads("//api.example-server.test/a.png"))
        assertFalse(loads("not a url"))
    }

    @Test fun signedAttachmentLinksOnR2Load() {
        assertTrue(loads("https://acct.r2.cloudflarestorage.com/bucket/obj.png?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=abc"))
        assertFalse(loads("https://acct.r2.cloudflarestorage.com/bucket/obj.png"))
        assertFalse(loads("https://r2.cloudflarestorage.com.evil.test/bucket/obj.png?X-Amz-Signature=abc"))
        assertFalse(loads("https://evil.test/r2.cloudflarestorage.com/obj.png?X-Amz-Signature=abc"))
        assertFalse(loads("http://acct.r2.cloudflarestorage.com/bucket/obj.png?X-Amz-Signature=abc"))
    }

    @Test fun theOriginHostAndReplyMarkersStayBlocked() {
        assertFalse(ExternalImagePolicy.autoLoads("https://nuphos.ai/a.png", listOf("https://nuphos.ai")))
        assertFalse(ExternalImagePolicy.autoLoads("https://api.mexerica.app/_reply-images/0123456789abcdef01234567", listOf("https://api.mexerica.app")))
    }

    @Test fun theCardNamesTheDomain() {
        assertEquals("example.com", ExternalImagePolicy.cardHost("https://Example.com./pixel.png"))
        assertEquals("xn--e1afmkfd.test", ExternalImagePolicy.cardHost("https://xn--e1afmkfd.test/a.png"))
        assertNull(ExternalImagePolicy.cardHost("http://example.com/a.png"))
        assertNull(ExternalImagePolicy.cardHost("file:///etc/hosts"))
        assertNull(ExternalImagePolicy.cardHost("https://user:pw@example.com/a.png"))
    }

    @Test fun redirectsStayOnOurServerOrTheChosenSite() {
        fun follows(from: String, to: String) = ExternalImagePolicy.followsRedirect(from.toHttpUrl(), to.toHttpUrl(), server)
        assertTrue(follows("https://api.example-server.test/a", "https://api.example-server.test/b"))
        assertFalse(follows("https://api.example-server.test/a", "https://tracker.example.com/pixel.png"))
        assertTrue(follows("https://tracker.example.com/a", "https://tracker.example.com/b"))
        assertTrue(follows("https://Tracker.example.com./a", "https://tracker.example.com/b"))
        assertFalse(follows("https://tracker.example.com/a", "https://other.example.com/b"))
        assertFalse(follows("https://tracker.example.com/a", "http://tracker.example.com/b"))
        assertFalse(follows("https://tracker.example.com/a", "https://cdn.nuphos.ai/b"))
        assertTrue(follows("https://tracker.example.com/a", "https://api.example-server.test/b"))
        assertTrue(follows("https://tracker.example.com/a", "https://acct.r2.cloudflarestorage.com/b/o.png?X-Amz-Signature=abc"))
    }

    @Test fun aTapLoadsOnlyThatImage() {
        val a = "https://tracker.example.com/a.png"
        val b = "https://tracker.example.com/b.png"
        assertFalse(ExternalImageApprovals.loads(a))
        ExternalImageApprovals.approve(a)
        assertTrue(ExternalImageApprovals.loads(a))
        assertFalse(ExternalImageApprovals.loads(b))
    }

    @Test fun everyImageAMessageCarriesNeedsATapUnlessItIsOurs() {
        val own = "${BackendOrigin.current}/files/own.png"
        val text = """
            ![a](https://tracker-one.example.com/a.png)
            <img src="https://tracker-two.example.com/b.png" width="40">
            Inline ![c](https://tracker-three.example.com/c.png) text [![d](https://tracker-four.example.com/d.png)](https://example.com)
            | A | B |
            |---|---|
            | ![e](https://tracker-five.example.com/e.png) | <img src="$own"> |
        """.trimIndent()
        val images = splitMarkdownSegments(text).filterIsInstance<MarkdownSegment.Image>().map { it.url }
        assertEquals(6, images.size)
        val automatic = images.filter { ExternalImageApprovals.loads(it) }
        assertEquals(listOf(own), automatic)
    }
}
