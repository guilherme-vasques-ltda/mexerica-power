import { filterCatalogIds } from '@mexerica/chat-ui'

import type { ChatUiCatalogId } from '@mexerica/chat-ui'

/**
 * Inline UI catalog IDs this Desktop version can draw.
 * Each renderer PR (MEP-1092..MEP-1095) adds its ID here once the component lands.
 */
export const SUPPORTED_UI_CATALOG: readonly ChatUiCatalogId[] = []

export type ServerChatUiSupport = {
  supported: boolean
  catalog: ChatUiCatalogId[]
}

/**
 * Reads the server's `GET /agent/bots/capabilities` announcement for inline UI blocks (MEP-52).
 * Older servers omit these fields and return `{ supported: false, catalog: [] }`.
 */
export function serverChatUiSupport(payload: unknown): ServerChatUiSupport {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { supported: false, catalog: [] }
  }
  const record = payload as Record<string, unknown>

  if (record.chatUiRender !== true) {
    return { supported: false, catalog: [] }
  }

  return {
    supported: true,
    catalog: filterCatalogIds(record.chatUiCatalog),
  }
}
