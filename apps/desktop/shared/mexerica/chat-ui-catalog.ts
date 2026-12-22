import type { ChatUiCatalogId } from '@mexerica/chat-ui'

/**
 * The chat UI blocks this app draws, sent as `clientCapabilities.uiCatalog` (MEP-1091). The
 * server offers the model only these; any other block reaches this app as its Markdown fallback.
 * A block joins the list in the same change that ships its renderer.
 */
export const DESKTOP_UI_CATALOG: readonly ChatUiCatalogId[] = [
  'callout@1',
  'info-card@1',
  'data-table@1',
  'sources@1',
  'link-preview@1',
  'map@1',
  'message-draft@1',
  'status-list@1',
]

/** What /agent/mexerica-chat-ui/capabilities announced; an older server announces nothing. */
export type ChatUiServerCapabilities = { uiCatalog: boolean; renderUi: boolean; catalog: string[] }

export const NO_CHAT_UI_CAPABILITIES: ChatUiServerCapabilities = {
  uiCatalog: false,
  renderUi: false,
  catalog: [],
}

export function parseChatUiCapabilities(raw: unknown): ChatUiServerCapabilities {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return NO_CHAT_UI_CAPABILITIES
  const body = raw as Record<string, unknown>

  if (body.uiCatalog !== 1) return NO_CHAT_UI_CAPABILITIES
  const catalog = Array.isArray(body.catalog)
    ? body.catalog.filter((id): id is string => typeof id === 'string')
    : []

  return { uiCatalog: true, renderUi: body.renderUi === 1, catalog }
}
