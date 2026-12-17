import { parseCatalogPage } from './contract.ts'

import type { CatalogService } from './contract.ts'

const PREFIX = 'mexerica.catalog-index.v1:'

export type StoredIndex = { items: CatalogService[]; savedAt: number }

/**
 * The last whole catalog this computer received for a team, so Connectors opens with it at once
 * while a fresh one is read. Anything unreadable counts as nothing saved.
 */
export function readStoredIndex(
  teamId: string,
  storage: Storage = localStorage,
): StoredIndex | null {
  try {
    const value = JSON.parse(storage.getItem(PREFIX + teamId) ?? 'null') as {
      items?: unknown
      savedAt?: unknown
    } | null

    if (!value || typeof value.savedAt !== 'number' || !Array.isArray(value.items)) return null

    return { items: parseCatalogPage({ items: value.items }).items, savedAt: value.savedAt }
  } catch {
    return null
  }
}

export function saveStoredIndex(
  teamId: string,
  items: CatalogService[],
  savedAt = Date.now(),
  storage: Storage = localStorage,
) {
  try {
    storage.setItem(PREFIX + teamId, JSON.stringify({ items, savedAt }))
  } catch {
    // A full storage only costs the instant opening next time.
  }
}
