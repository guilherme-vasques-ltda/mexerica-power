package ai.nuphos.android

import ai.nuphos.android.mexerica.MexericaPasskeys
import ai.nuphos.android.model.ReplyFiles
import ai.nuphos.android.ui.components.replyMarkerLabel
import org.intellij.markdown.flavours.gfm.GFMTokenTypes
import org.intellij.markdown.MarkdownElementTypes
import org.intellij.markdown.ast.ASTNode
import org.intellij.markdown.flavours.gfm.GFMFlavourDescriptor
import org.intellij.markdown.parser.MarkdownParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ReplyMarkerLinkTest {
    @Test fun aFileCitationAddressIsAMarkerAndNeverALink() {
        assertTrue(ReplyFiles.isMarker("https://nuphos.ai/_reply-images/0123456789abcdef01234567"))
        assertTrue(ReplyFiles.isMarker("https://NUPHOS.AI./_reply-images/short"))
        assertTrue(ReplyFiles.isMarker(" https://nuphos.ai/_reply-images/x "))
        assertFalse(ReplyFiles.isMarker("https://nuphos.ai/docs"))
        assertFalse(ReplyFiles.isMarker("https://example.com/_reply-images/0123456789abcdef01234567"))
        assertFalse(ReplyFiles.isMarker("https://mexerica.app/_reply-images/0123456789abcdef01234567"))
        assertFalse(ReplyFiles.isMarker("not a url"))
    }

    @Test fun passkeysStayOff() {
        assertFalse(MexericaPasskeys.ENABLED)
    }

    private fun labels(text: String): List<String?> {
        val root = MarkdownParser(GFMFlavourDescriptor()).buildMarkdownTreeFromString(text)
        fun walk(node: ASTNode): List<ASTNode> = listOf(node) + node.children.flatMap(::walk)
        return walk(root).filter {
            val nested = it.parent?.type in setOf(MarkdownElementTypes.LINK_TEXT, MarkdownElementTypes.LINK_DESTINATION,
                MarkdownElementTypes.INLINE_LINK, MarkdownElementTypes.AUTOLINK)
            it.type == MarkdownElementTypes.IMAGE || (!nested && (it.type == MarkdownElementTypes.AUTOLINK || it.type == GFMTokenTypes.GFM_AUTOLINK)) ||
                (it.type in setOf(MarkdownElementTypes.INLINE_LINK, MarkdownElementTypes.FULL_REFERENCE_LINK, MarkdownElementTypes.SHORT_REFERENCE_LINK) && it.parent?.type != MarkdownElementTypes.IMAGE)
        }
            .map { replyMarkerLabel(text, it) }
    }

    @Test fun aCitationInTheMiddleOfTextShowsItsCaptionWithoutALink() {
        val id = "0123456789abcdef01234567"
        assertEquals(listOf("release notes"), labels("See ![release notes](https://nuphos.ai/_reply-images/$id) here"))
        assertEquals(listOf("the file"), labels("Open [the file](https://nuphos.ai/_reply-images/$id) now"))
        assertEquals(listOf(""), labels("See ![](https://nuphos.ai/_reply-images/$id) here"))
        assertEquals(listOf<String?>(null), labels("See ![chart](https://example.com/chart.png) here"))
        assertNull(labels("Read [docs](https://nuphos.ai/docs)").single())
    }

    @Test fun autolinksAndBareAddressesOfACitationAreNotLinks() {
        assertEquals(listOf(""), labels("See <https://nuphos.ai/_reply-images/abc> here"))
        assertEquals(listOf(""), labels("See https://nuphos.ai/_reply-images/abc here"))
        assertEquals(listOf<String?>(null), labels("See <https://example.com/x> here"))
        assertEquals(listOf("x"), labels("See [x](<https://NUPHOS.AI./_reply-images/abc>) here"))
    }

    @Test fun aReferenceToACitationShowsItsTextWithoutALink() {
        assertEquals(listOf("arquivo"), labels("[arquivo][f]\n\n[f]:\n  https://nuphos.ai/_reply-images/abc"))
        assertEquals(listOf("f"), labels("[f]\n\n[F]: <https://NUPHOS.AI./_reply-images/abc>"))
        assertEquals(listOf("foto"), labels("![foto][f]\n\n[f]: https://nuphos.ai/_reply-images/abc"))
        assertEquals(listOf<String?>(null), labels("[docs][d]\n\n[d]: https://example.com/docs"))
        assertEquals(listOf("arquivo"), labels("[arquivo][f]\n\n[f]: https://example.com/docs\n[f]: https://nuphos.ai/_reply-images/abc"))
        assertEquals(listOf<String?>(null), labels("[docs][f]\n\n[f]: https://nuphos.ai/_reply-images/abc\n[f]: https://example.com/docs"))
    }
}
