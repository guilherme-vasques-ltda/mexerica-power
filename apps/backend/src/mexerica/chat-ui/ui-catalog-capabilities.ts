import { CATALOG_IDS, filterCatalogIds } from '@mexerica/chat-ui'
import { Hono } from 'hono'

import { DECISION_UI } from '../projects/decision-capability'
import { FOLLOW_UP_UI } from '../mail/follow-up-capability'

import type { ChatUiCatalogId } from '@mexerica/chat-ui'

/**
 * Sanitizes `clientCapabilities.uiCatalog` (MEP-1091) into the catalog ids this server knows,
 * in catalog order. Absent, malformed or empty means the client draws no block, and the model
 * is offered none: it answers in text, as it does for an app that predates the field.
 */
export function normalizeClientUiCatalog(raw: unknown): ChatUiCatalogId[] | undefined {
  const ids = filterCatalogIds(raw)

  return ids.length > 0 ? ids : undefined
}

/** What /agent/mexerica-chat-ui/capabilities says: the field it reads and the blocks it knows. */
export const chatUiCapabilities = () => ({ uiCatalog: 1, renderUi: 1, catalog: [...CATALOG_IDS] })

/** An app asks before relying on blocks; a server without the route answers 404, so none. */
export function createChatUiRoutes() {
  const app = new Hono()

  app.get('/mexerica-chat-ui/capabilities', (c) => c.json(chatUiCapabilities()))

  return app
}

export function normalizeDirectChatUiCatalog(raw: unknown): string[] | undefined {
  const blocks = normalizeClientUiCatalog(raw)

  const extra = Array.isArray(raw)
    ? [FOLLOW_UP_UI, DECISION_UI].filter((id) => raw.includes(id))
    : []

  return extra.length ? [...(blocks ?? []), ...extra] : blocks
}
