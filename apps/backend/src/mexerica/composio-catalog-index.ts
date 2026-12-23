import { config } from '@/config'
import { publicBackendUrl } from '@/lib/claude-code-preview/runtime-backend-url'
import { composioRequest } from '@/lib/composio'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { service } from './composio-catalog'
import { createCatalogRefresh } from './composio-catalog-refresh'
import { mongoCatalogStore } from './composio-catalog-store'
import { createCustomToolkits } from './composio-custom-toolkits'
import { migratedCatalogToolkits } from './composio-google-toolkits'

import type { CatalogSnapshot, CatalogStore } from './composio-catalog-store'
import type { LogoTone } from './composio-logo-tone'

/** How long this instance answers from what it last read of the stored catalog. */
const RELOAD_MS = 5 * 60 * 1000

/**
 * Where the apps load a service's kept logo from, on this server's public https address. `tone`
 * names the theme it disappears on, where it needs a background; an older app just loads it.
 */
export function keptLogoUrl(
  slug: string,
  version: string,
  base: string | undefined,
  tone: LogoTone | null = null,
) {
  const on = tone ? `&tone=${tone}` : ''

  return base?.startsWith('https://')
    ? `${base.replace(/\/$/u, '')}/composio-catalog/logos/${encodeURIComponent(slug)}?v=${version}${on}`
    : null
}

/**
 * The whole catalog in one list, from the copy the server keeps in its database and refreshes
 * once a day (composio-catalog-refresh.ts). Opening a screen never reads the provider: with no
 * copy yet, the first refresh starts behind the answer, which says the catalog is warming.
 */
export function createCatalogIndex(
  request = composioRequest<unknown>,
  options: {
    genericKeys?: () => boolean
    migrated?: () => readonly string[]
    now?: () => number
    custom?: ReturnType<typeof createCustomToolkits>
    store?: CatalogStore
    refresh?: () => Promise<boolean>
    logoBase?: () => string | undefined
  } = {},
) {
  const custom = options.custom ?? createCustomToolkits(request)
  const genericKeys = options.genericKeys ?? (() => config.byos.mexericaComposioGenericKeys)
  const migrated = options.migrated ?? (() => migratedCatalogToolkits())
  const now = options.now ?? Date.now
  const store = options.store ?? mongoCatalogStore()
  const refresh = options.refresh ?? createCatalogRefresh({ request, store })
  const logoBase = options.logoBase ?? publicBackendUrl

  type Item = ReturnType<typeof service>[number]
  let kept: { snapshot: CatalogSnapshot; loadedAt: number } | null = null
  let projected: { key: string; snapshot: CatalogSnapshot; items: Item[] } | null = null

  async function snapshot() {
    if (kept && now() - kept.loadedAt < RELOAD_MS) return kept.snapshot
    let read: CatalogSnapshot | null

    try {
      read = await store.read()
    } catch (error) {
      if (kept) return kept.snapshot
      logError('mexerica.composio_catalog.store_read_failed', error)
      throw new AppError(503, 'composio_catalog_unavailable', 'Could not read the Composio catalog')
    }
    if (!read) {
      refresh().catch((error: unknown) => {
        logError('mexerica.composio_catalog.refresh_failed', error)
      })
      throw new AppError(503, 'composio_catalog_warming', 'The catalog is being prepared')
    }
    kept = { snapshot: read, loadedAt: now() }

    return read
  }

  async function nativeIndex() {
    const current = await snapshot()
    const base = logoBase()
    const key = [genericKeys(), migrated().join(','), base ?? ''].join('|')

    if (projected?.snapshot !== current || projected.key !== key) {
      const items = current.rows
        .flatMap((row) => service(row, genericKeys(), migrated()))
        .map((item) => {
          const version = current.logos.get(item.slug)
          const logoUrl = version
            ? keptLogoUrl(item.slug, version, base, current.tones.get(item.slug))
            : null

          return logoUrl ? { ...item, logoUrl } : item
        })

      projected = { key, snapshot: current, items }
    }

    return projected.items
  }

  /** The project's own toolkits first, read apart (kept 5 minutes): a failure there hides only them. */
  return async function listIndex() {
    const [own, items] = await Promise.all([custom.list().catch(() => []), nativeIndex()])

    return { items: [...own, ...items], nextCursor: null }
  }
}
