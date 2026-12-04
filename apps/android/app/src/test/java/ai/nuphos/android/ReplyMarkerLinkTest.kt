package ai.nuphos.android

import ai.nuphos.android.mexerica.MexericaPasskeys
import ai.nuphos.android.model.ReplyFiles
import ai.nuphos.android.ui.components.replyMarkerLabel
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
        return walk(root).filter { it.type == MarkdownElementTypes.IMAGE || (it.type == MarkdownElementTypes.INLINE_LINK && it.parent?.type != MarkdownElementTypes.IMAGE) }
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
}
