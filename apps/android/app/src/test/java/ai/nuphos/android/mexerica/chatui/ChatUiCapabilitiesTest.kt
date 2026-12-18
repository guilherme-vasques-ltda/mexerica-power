package ai.nuphos.android.mexerica.chatui

import ai.nuphos.android.R
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.mexerica.MexericaToolLabels
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ChatUiCapabilitiesTest {
    @Test
    fun supportedCatalogStartsEmptyUntilNativeRenderersLand() {
        assertTrue(ChatUiCapabilities.supportedCatalog.isEmpty())
    }

    @Test
    fun serverSupportsRenderUiHandlesLegacyAndCurrentServers() {
        assertFalse(ChatUiCapabilities.serverSupportsRenderUi(null))
        assertFalse(ChatUiCapabilities.serverSupportsRenderUi(emptyMap()))
        assertTrue(ChatUiCapabilities.serverSupportsRenderUi(mapOf("chatUiRender" to JsonValue.Bool(true))))
    }

    @Test
    fun renderUiMapsToTranslatedResourceNeverRawName() {
        assertEquals(R.string.mexerica_tool_showing_visual_block, MexericaToolLabels.labelRes("render_ui"))
        assertEquals(
            R.string.mexerica_tool_showing_visual_block,
            MexericaToolLabels.labelRes("mcp__nuphos-tools__render_ui"),
        )
    }
}
