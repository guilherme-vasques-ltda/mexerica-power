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
  'task-board@1',
  'layout-plan@1',
  'quantity-estimate@1',
]
