package ai.nuphos.android.ui.chat

import ai.nuphos.android.ui.components.Visualize
import org.junit.Assert.*
import org.junit.Test

class ArtifactDocumentTest {
    private fun directives(doc: String): Map<String, List<String>> {
        val policy = Regex("Content-Security-Policy\" content=\"([^\"]+)\"").find(doc)!!.groupValues[1]
        return policy.split("; ").associate { part -> part.split(" ").let { it[0] to it.drop(1) } }
    }

    @Test fun thePolicyComesBeforeAnythingThePageWrites() {
        val doc = ArtifactDocument.of("<!doctype html><html><head><script src=\"https://evil.example/x.js\"></script></head><body>x</body></html>")
        val policy = doc.indexOf("Content-Security-Policy")
        assertTrue(policy in 0 until doc.indexOf("evil.example"))
        assertTrue(doc.indexOf("RTCPeerConnection") in policy until doc.indexOf("evil.example"))
        assertTrue(doc.startsWith("<!doctype html><html><head>"))
    }

    @Test fun librariesOnlyFromTheVisualizationCdnsAndNoOtherNetwork() {
        val d = directives(ArtifactDocument.of("<p>x</p>"))
        val cdns = listOf("https://cdn.jsdelivr.net", "https://unpkg.com", "https://cdnjs.cloudflare.com")
        for (name in listOf("script-src", "style-src", "font-src"))
            assertEquals(name, cdns, d[name]!!.filter { it.startsWith("http") })
        assertEquals(listOf("'none'"), d["default-src"])
        assertEquals(listOf("'none'"), d["connect-src"])
        assertEquals(listOf("data:", "blob:"), d["img-src"])
        assertEquals(listOf("data:", "blob:"), d["media-src"])
        assertEquals(listOf("'none'"), d["frame-src"])
        assertEquals(listOf("'none'"), d["form-action"])
        assertTrue(ArtifactDocument.of("").contains(Visualize.CSP))
        assertEquals(listOf("'script'"), d["require-trusted-types-for"])
    }

    @Test fun pageScriptKeepsWorkingButAJavascriptUrlDoesNot() {
        val doc = ArtifactDocument.of("<p>x</p>")
        val policy = doc.indexOf("createPolicy('default'")
        assertTrue(policy in 0 until doc.indexOf("<p>x</p>"))
        assertTrue(doc.contains("createHTML:function(s){return s}"))
        assertTrue(doc.contains("createScript:function(s,type,sink){return /^Location/.test(String(sink))?null:s}"))
        assertTrue(ArtifactDocument.NO_WEBRTC.contains("RTCPeerConnection"))
    }

    @Test fun aViewportOnlyWhenThePageBroughtNone() {
        assertTrue(ArtifactDocument.of("<p>x</p>").contains("width=device-width,initial-scale=1"))
        assertFalse(ArtifactDocument.of("<meta name=\"viewport\" content=\"width=600\">").contains("initial-scale=1"))
    }

    @Test fun onlyATappedWebOrMailLinkLeaves() {
        assertEquals("https://example.com/a", ArtifactDocument.linkToOpen("https://example.com/a", tapped = true))
        assertEquals("mailto:a@example.com", ArtifactDocument.linkToOpen("mailto:a@example.com", tapped = true))
        assertNull(ArtifactDocument.linkToOpen("https://example.com/?d=secret", tapped = false))
        assertNull(ArtifactDocument.linkToOpen("intent://x#Intent;end", tapped = true))
        assertNull(ArtifactDocument.linkToOpen("file:///sdcard/x", tapped = true))
        assertNull(ArtifactDocument.linkToOpen(null, tapped = true))
    }
}
