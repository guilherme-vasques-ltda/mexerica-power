package ai.nuphos.android.mexerica.chatui

import ai.nuphos.android.data.JsonValue

/**
 * Inline UI catalog IDs this Android build can render natively.
 * Phase 3 (MEP-1107) adds native block IDs here as each renderer lands.
 */
object ChatUiCapabilities {
    val supportedCatalog: List<String> = emptyList()

    /** Reads the server's `GET /agent/bots/capabilities` announcement for inline UI blocks (MEP-52). */
    fun serverSupportsRenderUi(payload: Map<String, JsonValue>?): Boolean =
        payload?.get("chatUiRender")?.boolValue == true
}
