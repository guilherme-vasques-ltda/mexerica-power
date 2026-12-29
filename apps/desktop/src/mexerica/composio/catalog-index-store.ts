import { parseCatalogPage } from './contract.ts'

import type { CatalogCapabilities, CatalogService } from './contract.ts'

const PREFIX = 'mexerica.catalog-index.v1:'
const CAPS_PREFIX = 'mexerica.catalog-caps.v1:'
const PLACES_PREFIX = 'mexerica.catalog-places.v1:'

type StoredIndex = { items: CatalogService[]; savedAt: number }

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
  // What still needs setup on the server has no card to open with, and is most of the catalog.
  const kept = items.filter(({ authState }) => authState !== 'needs_setup')

  save(PREFIX + teamId, { items: kept, savedAt }, storage)
}

/**
 * What the server offered this team the last time it answered, so the saved list and the accounts
 * do not wait for it to say so again. Only the opening uses it: its next answer replaces it.
 */
export function readStoredCapabilities(
  teamId: string,
  storage: Storage = localStorage,
): CatalogCapabilities | null {
  try {
    const value = JSON.parse(storage.getItem(CAPS_PREFIX + teamId) ?? 'null') as Record<
      string,
      unknown
    > | null

    return typeof value?.catalog === 'boolean' && typeof value.connections === 'boolean'
      ? (value as CatalogCapabilities)
      : null
  } catch {
    return null
  }
}

export function saveStoredCapabilities(
  teamId: string,
  caps: CatalogCapabilities,
  storage: Storage = localStorage,
) {
  save(CAPS_PREFIX + teamId, caps, storage)
}

/**
 * Which cards were on top as connected the last time every account was read, by the card's key and
 * never by an account's name. It only holds their places while the accounts are read again: it
 * never says that a service is connected.
 */
export function readConnectedPlaces(teamId: string, storage: Storage = localStorage): string[] {
  try {
    const value: unknown = JSON.parse(storage.getItem(PLACES_PREFIX + teamId) ?? '[]')

    return Array.isArray(value) ? value.filter((key) => typeof key === 'string') : []
  } catch {
    return []
  }
}

export function saveConnectedPlaces(
  teamId: string,
  keys: readonly string[],
  storage: Storage = localStorage,
) {
  save(PLACES_PREFIX + teamId, keys, storage)
}

function save(key: string, value: unknown, storage: Storage) {
  try {
    storage.setItem(key, JSON.stringify(value))
  } catch {
    // A full storage only costs the instant opening next time.
  }
}
