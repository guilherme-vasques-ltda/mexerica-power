import { CATALOG_IDS, filterCatalogIds } from '@mexerica/chat-ui'

import type { ChatUiCatalogId } from '@mexerica/chat-ui'

/**
 * Sanitizes `clientCapabilities.uiCatalog` into known catalog IDs in canonical order.
 * Returns `undefined` when the client did not send `uiCatalog` (legacy app).
 */
export function normalizeClientUiCatalog(raw: unknown): ChatUiCatalogId[] | undefined {
  if (raw === undefined || raw === null) return undefined

  return filterCatalogIds(raw)
}

/**
 * Advertised on `GET /agent/bots/capabilities` so newer clients can detect server
 * support for `render_ui` and see the catalog IDs the server understands (MEP-52).
 */
export function chatUiCapabilities(): {
  chatUiRender: true
  chatUiCatalog: ChatUiCatalogId[]
} {
  return {
    chatUiRender: true,
    chatUiCatalog: [...CATALOG_IDS],
  }
}
