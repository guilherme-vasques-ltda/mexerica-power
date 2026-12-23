// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android

import ai.nuphos.android.ui.components.SingleTilde
import ai.nuphos.android.ui.components.replyMarkerLabel
import ai.nuphos.android.ui.components.shownCallout
import ai.nuphos.android.ui.components.shownTaskItems
import org.intellij.markdown.MarkdownElementTypes
import org.intellij.markdown.ast.ASTNode
import org.intellij.markdown.flavours.gfm.GFMElementTypes
import org.intellij.markdown.flavours.gfm.GFMFlavourDescriptor
import org.intellij.markdown.parser.MarkdownParser
import org.junit.Assert.assertEquals
import org.junit.Test

/** A lone `~` stays a tilde in chat Markdown; only `~~` strikes text through, as on Desktop and iOS. */
class SingleTildeTest {
    private fun struck(markdown: String): List<String> {
        val parsed = SingleTilde.escaped(markdown)
        val found = mutableListOf<String>()
        fun walk(node: ASTNode) {
            if (node.type == GFMElementTypes.STRIKETHROUGH) found += parsed.substring(node.startOffset, node.endOffset)
            node.children.forEach(::walk)
        }
        walk(MarkdownParser(GFMFlavourDescriptor()).buildMarkdownTreeFromString(parsed))
        return found
    }

    @Test fun loneTildesNextToEmphasisStrikeNothing() {
        listOf(
            "**a** ~/x and~/y",
            "*b* about~3 GB to~5 GB",
            "*b* ~/p q~/r",
            "- **item** ~/x and~/y",
            "> *quote* ~/p q~/r",
            "**a** ~b~ *c*",
        ).forEach { assertEquals(it, emptyList<String>(), struck(it)) }
    }

    @Test fun doubleTildesStillStrikeThrough() {
        assertEquals(listOf("~~double~~"), struck("**a** ~~double~~ *c*"))
        assertEquals(listOf("~~old~~"), struck("Copy ~/a and~/b, ~~old~~ plan"))
    }

    @Test fun escapesEachLoneTildeOnly() {
        assertEquals("""**a** \~/x and\~/y""", SingleTilde.escaped("**a** ~/x and~/y"))
        assertEquals("""\~a ~~b~~ \~c""", SingleTilde.escaped("~a ~~b~~ ~c"))
        assertEquals("""already \~ escaped""", SingleTilde.escaped("""already \~ escaped"""))
        assertEquals("No tilde here", SingleTilde.escaped("No tilde here"))
    }

    @Test fun literalTextKeepsItsTildes() {
        listOf(
            "Run `cd ~/a and~/b` first",
            "Run ``a ` ~/b`` first",
            "```sh\ncp ~/a ~/b\n```",
            "~~~\ncp ~/a ~/b\n~~~",
            "- step\n  ```\n  cp ~/a ~/b\n  ```",
            "Text\n\n    cp ~/a ~/b",
            "See <https://example.com/~a> and https://example.com/~b or www.example.com/~c",
        ).forEach { assertEquals(it, it, SingleTilde.escaped(it)) }
    }

    @Test fun proseAroundLiteralTextIsStillEscaped() {
        assertEquals("""\~/a `~/b` \~/c""", SingleTilde.escaped("~/a `~/b` ~/c"))
        assertEquals("```\n~/a\n```\n\\~/b and\\~/c", SingleTilde.escaped("```\n~/a\n```\n~/b and~/c"))
        assertEquals("""Unclosed `\~/a""", SingleTilde.escaped("Unclosed `~/a"))
    }

    @Test fun aChecklistShowsItsItemsAsWritten() {
        val list = "- [x] Copied ~/a and~/b\n- [ ] Free ~3 GB, `a\\~b` and ~~old~~"
        assertEquals(
            listOf("Copied ~/a and~/b", "Free ~3 GB, `a\\~b` and ~~old~~"),
            shownTaskItems(SingleTilde.escaped(list))?.map { it.text },
        )
    }

    @Test fun aCalloutShowsItsTitleAsWrittenAndItsBodyIsEscapedOnce() {
        val callout = shownCallout(SingleTilde.escaped("> [!NOTE] From ~3 GB to~5 GB\n> Copied ~/a and~/b"))!!
        assertEquals("From ~3 GB to~5 GB", callout.title)
        assertEquals("""Copied \~/a and\~/b""", callout.body)
        assertEquals(callout.body, SingleTilde.escaped(callout.body))
        assertEquals(emptyList<String>(), struck(callout.body))
    }

    @Test fun aFileCitationShowsItsCaptionAsWritten() {
        val text = SingleTilde.escaped("See ![~3 GB to~5 GB](https://nuphos.ai/_reply-images/abc) here")
        fun find(node: ASTNode): ASTNode? =
            if (node.type == MarkdownElementTypes.IMAGE) node else node.children.firstNotNullOfOrNull(::find)
        val image = find(MarkdownParser(GFMFlavourDescriptor()).buildMarkdownTreeFromString(text))!!
        assertEquals("~3 GB to~5 GB", replyMarkerLabel(text, image))
    }
}
