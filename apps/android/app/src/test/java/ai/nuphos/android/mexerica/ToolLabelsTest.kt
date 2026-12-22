package ai.nuphos.android.mexerica

import org.junit.Test
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull

class ToolLabelsTest {
    @Test
    fun anInternalToolNameLosesItsServerPrefix() {
        assertEquals(listOf("rename_conversation"), ToolLabels.tools("select:mcp__nuphos-tools__rename_conversation"))
        assertEquals(listOf("a", "b"), ToolLabels.tools("select:mcp__x__a,mcp__y__b"))
    }

    @Test
    fun aServerTitleLosesItsServerName() {
        assertEquals(listOf("list_credentials"), ToolLabels.tools("nuphos-credentials: list_credentials"))
        assertEquals(true, ToolLabels.isInternal("select:mcp__nuphos-tools__rename_conversation"))
        assertEquals(false, ToolLabels.isInternal("mcp__github__create_issue"))
    }

    @Test
    fun aNameThatIsNotAnInternalToolIsLeftAlone() {
        assertNull(ToolLabels.tools("bash"))
        assertNull(ToolLabels.tools("select:something"))
        assertEquals(listOf("Read", "Rename conversation"), ToolLabels.resources("select:Read,mcp__nuphos-tools__rename_conversation")?.map { it.second })
    }

    @Test
    fun theBotTranscriptionAndTranslationToolsHaveTheirOwnLabels() {
        assertEquals(
            listOf(ai.nuphos.android.R.string.mx_tool_transcribe_media, ai.nuphos.android.R.string.mx_tool_translate_text),
            ToolLabels.resources("select:mcp__nuphos-tools__transcribe_media,mcp__nuphos-tools__translate_text")?.map { it.first },
        )
    }

    @Test
    fun renderUiIsShownByItsLabel() {
        assertEquals(
            listOf(ai.nuphos.android.R.string.mx_tool_render_ui),
            ToolLabels.resources("mcp__nuphos-tools__render_ui")?.map { it.first },
        )
    }

    @Test
    fun theMethodProposalIsShownByItsLabel() {
        assertEquals(
            listOf(ai.nuphos.android.R.string.mx_tool_method_propose),
            ToolLabels.resources("mcp__nuphos-tools__method_propose")?.map { it.first },
        )
    }

    @Test
    fun anUnknownToolIsShownWithoutTheProductWord() {
        assertEquals("Do thing", ToolLabels.plain("nuphos_do_thing"))
    }
}
