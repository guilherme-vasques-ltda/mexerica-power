package ai.nuphos.android.mexerica.chatui

/**
 * The chat UI blocks this app draws, sent as `clientCapabilities.uiCatalog` (MEP-1091).
 * The server offers the model only these; any other block arrives as its Markdown fallback.
 * A block joins the list in the same change that ships its Compose view.
 */
object MexericaUiCatalog {
    val announced: List<String> = listOf("info-card@1", "message-draft@1", "status-list@1")
}
