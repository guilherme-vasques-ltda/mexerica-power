package ai.nuphos.android.mexerica.chatui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class MarkdownCalloutTest {
    @Test
    fun parsesAllFiveTypesCaseInsensitively() {
        val cases = listOf(
            "NOTE" to CalloutKind.NOTE,
            "tip" to CalloutKind.TIP,
            "Important" to CalloutKind.IMPORTANT,
            "WARNING" to CalloutKind.WARNING,
            "caution" to CalloutKind.CAUTION,
        )
        for ((token, expected) in cases) {
            val parsed = parseCalloutBlockQuote("> [!$token]\n> Body line")
            assertEquals(ParsedCallout(expected, null, "Body line"), parsed)
        }
    }

    @Test
    fun parsesCustomTitleAndNestedMarkdown() {
        val raw = "> [!TIP] Shortcut\n> Use `Cmd+K`:\n> - One\n> - Two"
        val parsed = parseCalloutBlockQuote(raw)
        assertEquals(
            ParsedCallout(CalloutKind.TIP, "Shortcut", "Use `Cmd+K`:\n- One\n- Two"),
            parsed,
        )
    }

    @Test
    fun rejectsUnknownIncompleteAndOrdinaryBlockquotes() {
        assertNull(parseCalloutBlockQuote("> [!FOO]\n> Unknown"))
        assertNull(parseCalloutBlockQuote("> [!WARN"))
        assertNull(parseCalloutBlockQuote("> Ordinary quote"))
    }
}
