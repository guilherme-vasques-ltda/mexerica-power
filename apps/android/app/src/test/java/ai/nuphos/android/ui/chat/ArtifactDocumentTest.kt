// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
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
        val doc = ArtifactDocument.page("<!doctype html><html><head><script src=\"https://evil.example/x.js\"></script></head><body>x</body></html>")
        val policy = doc.indexOf("Content-Security-Policy")
        assertTrue(policy in 0 until doc.indexOf("evil.example"))
        assertTrue(doc.indexOf("RTCPeerConnection") in policy until doc.indexOf("evil.example"))
        assertTrue(doc.startsWith("<!doctype html><html><head>"))
    }

    @Test fun librariesOnlyFromTheVisualizationCdnsAndNoOtherNetwork() {
        val d = directives(ArtifactDocument.page("<p>x</p>"))
        val cdns = listOf("https://cdn.jsdelivr.net", "https://unpkg.com", "https://cdnjs.cloudflare.com")
        for (name in listOf("script-src", "style-src", "font-src"))
            assertEquals(name, cdns, d[name]!!.filter { it.startsWith("http") })
        assertEquals(listOf("'none'"), d["default-src"])
        assertEquals(listOf("'none'"), d["connect-src"])
        assertEquals(listOf("data:", "blob:"), d["img-src"])
        assertEquals(listOf("data:", "blob:"), d["media-src"])
        assertEquals(listOf("'none'"), d["frame-src"])
        assertEquals(listOf("'none'"), d["form-action"])
        assertTrue(ArtifactDocument.page("").contains(Visualize.CSP))
        assertEquals(listOf("'script'"), d["require-trusted-types-for"])
    }

    @Test fun pageScriptKeepsWorkingButAJavascriptUrlDoesNot() {
        val doc = ArtifactDocument.page("<p>x</p>")
        val policy = doc.indexOf("createPolicy('default'")
        assertTrue(policy in 0 until doc.indexOf("<p>x</p>"))
        assertTrue(doc.contains("createHTML:function(s){return s}"))
        assertTrue(doc.contains("createScript:function(s,type,sink){return /^Location/.test(String(sink))?null:s}"))
        assertTrue(ArtifactDocument.NO_WEBRTC.contains("RTCPeerConnection"))
    }

    @Test fun aViewportOnlyWhenThePageBroughtNone() {
        assertTrue(ArtifactDocument.page("<p>x</p>").contains("width=device-width,initial-scale=1"))
        assertFalse(ArtifactDocument.page("<meta name=\"viewport\" content=\"width=600\">").contains("initial-scale=1"))
    }

    @Test fun bothPreviewsInstallTheFrameGuardBeforeInertTemplateContent() {
        val html = """<template SHADOWROOTMODE="open"><p>Template sample</p></template>"""
        for (doc in listOf(ArtifactDocument.page(html), Visualize.document(html, false, emptyMap()))) {
            val content = doc.indexOf("<template")
            assertTrue(doc.indexOf("MutationObserver") in 0 until content)
            assertTrue(doc.substring(content).startsWith("""<template data-removed-shadowrootmode="open">"""))
        }
    }

    @Test fun bothPreviewsRemoveStaticResourceHintsButKeepStylesheets() {
        val stylesheet = """<link title=" rel=preload" data-rel=preload rel=stylesheet href="/preload.css">"""
        val html = """<LINK rel='DNS-PREFETCH' href='//example.test'>${stylesheet}<link rel="stylesheet modulepreload" href="/script.js"><p>Visible</p>"""
        for (doc in listOf(ArtifactDocument.page(html), Visualize.document(html, false, emptyMap()))) {
            assertTrue(doc.contains(stylesheet))
            assertTrue(doc.indexOf("Content-Security-Policy") in 0 until doc.indexOf(stylesheet))
            assertFalse(doc.contains("example.test"))
            assertFalse(doc.contains("modulepreload"))
            assertTrue(doc.endsWith("<p>Visible</p>"))
        }
    }

    @Test fun theWebViewLoadsAShellWithThePageInASandboxedFrame() {
        val page = ArtifactDocument.page("<p title=\"a&b\">x</p>")
        val shell = ArtifactDocument.of("<p title=\"a&b\">x</p>")
        assertTrue(shell.contains("<iframe sandbox=\"allow-scripts allow-top-navigation-by-user-activation\" srcdoc=\""))
        assertTrue(shell.contains(page.replace("&", "&amp;").replace("\"", "&quot;")))
        assertFalse(shell.substringBefore("<iframe").contains("<script"))
        assertFalse(ArtifactDocument.SANDBOX.contains("allow-same-origin"))
        assertFalse(ArtifactDocument.SANDBOX.contains("allow-popups"))
        assertTrue(shell.indexOf("Content-Security-Policy") in 0 until shell.indexOf("<iframe"))
        assertTrue(page.contains("<base target=\"_top\">"))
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
