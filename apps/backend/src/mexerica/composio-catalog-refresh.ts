import { z } from 'zod'

import { config } from '@/config'
import { composioRequest } from '@/lib/composio'
import { logError, logEvent } from '@/lib/observability'

import { fetchProviderLogo, logoSource } from './composio-catalog-logos'
import { catalogRowSchema, mongoCatalogStore } from './composio-catalog-store'

import type { CatalogRow, CatalogStore } from './composio-catalog-store'

/** The catalog is read again once a day; until then every screen answers from the stored one. */
export const CATALOG_REFRESH_MS = 24 * 60 * 60 * 1000
const CHECK_EVERY_MS = 60 * 60 * 1000
const FIRST_CHECK_MS = 5_000
const LEASE_MS = 30 * 60 * 1000
const PAGE_LIMIT = 250
const MAX_PAGES = 200
const PAGE_TIMEOUT_MS = 60_000
const PAGE_TRIES = 3
const RETRY_DELAY_MS = 5_000
const LOGO_READS_AT_ONCE = 4

const pageShape = z.object({
  items: z.array(z.unknown()).max(PAGE_LIMIT),
  next_cursor: z
    .string()
    .max(512)
    .nullish()
    .transform((value) => value ?? null),
})

type Request = (
  method: string,
  path: string,
  body?: unknown,
  timeoutMs?: number,
) => Promise<unknown>

async function readPage(request: Request, path: string, wait: (ms: number) => Promise<void>) {
  for (let attempt = 1; ; attempt++) {
    try {
      return pageShape.parse(await request('GET', path, undefined, PAGE_TIMEOUT_MS))
    } catch (error) {
      if (attempt >= PAGE_TRIES) throw error
      await wait(RETRY_DELAY_MS * attempt)
    }
  }
}

/**
 * Every native service the provider lists, page by page. A row that does not read is left out
 * and counted, so one bad entry never costs the whole catalog; a page that keeps failing does.
 */
export async function readProviderCatalog(
  request: Request = composioRequest<unknown>,
  wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
) {
  const rows: CatalogRow[] = []
  const seen = new Set<string>()
  let skipped = 0
  let cursor: string | null = null

  for (let read = 0; read < MAX_PAGES; read++) {
    const params = new URLSearchParams({ type: 'native', limit: String(PAGE_LIMIT) })

    if (cursor) params.set('cursor', cursor)
    const page = await readPage(request, `/toolkits?${params.toString()}`, wait)

    for (const item of page.items) {
      const row = catalogRowSchema.safeParse(item)

      if (!row.success) skipped++
      else if (!seen.has(row.data.slug)) {
        seen.add(row.data.slug)
        rows.push(row.data)
      }
    }
    if (!page.next_cursor || page.next_cursor === cursor) {
      if (rows.length === 0) throw new Error('The provider catalog came back empty')

      return { rows, skipped }
    }
    cursor = page.next_cursor
  }
  throw new Error('The provider catalog has more pages than expected')
}

/** Keeps each service's logo: reads the new or changed ones, drops the ones no service uses. */
export async function syncCatalogLogos(
  store: CatalogStore,
  rows: readonly CatalogRow[],
  readLogo: typeof fetchProviderLogo,
  now: Date,
) {
  const kept = await store.logoSources()
  const wanted = rows.flatMap((row) => {
    const url = logoSource(row.meta.logo)

    return url ? [{ slug: row.slug, url }] : []
  })
  const missing = wanted.filter(({ slug, url }) => kept.get(slug) !== url)
  let failed = 0

  for (let start = 0; start < missing.length; start += LOGO_READS_AT_ONCE) {
    await Promise.all(
      missing.slice(start, start + LOGO_READS_AT_ONCE).map(async ({ slug, url }) => {
        try {
          await store.saveLogo(slug, await readLogo(url), now)
        } catch {
          failed++
        }
      }),
    )
  }
  await store.dropLogos(wanted.map(({ slug }) => slug))

  return { read: missing.length - failed, failed }
}

/**
 * One refresh of the stored catalog: read it whole from the provider, keep it, then its logos.
 * Only one runs here at a time and only one across instances (a lease in the database); a failed
 * read keeps the catalog there was.
 */
export function createCatalogRefresh({
  request = composioRequest<unknown>,
  store = mongoCatalogStore(),
  readLogo = fetchProviderLogo,
  now = () => new Date(),
  wait,
  logos = () => true,
}: {
  logos?: () => boolean
  request?: Request
  store?: CatalogStore
  readLogo?: typeof fetchProviderLogo
  now?: () => Date
  wait?: (ms: number) => Promise<void>
} = {}) {
  let running: Promise<boolean> | null = null

  async function run() {
    const started = now()

    if (!(await store.claim(started, new Date(started.getTime() + LEASE_MS)))) return false
    try {
      const { rows, skipped } = await readProviderCatalog(request, wait)

      await store.save(rows, now())
      const kept = logos()
        ? await syncCatalogLogos(store, rows, readLogo, now())
        : { read: 0, failed: 0 }

      logEvent('info', 'mexerica.composio_catalog.refreshed', {
        services: rows.length,
        skipped,
        logosRead: kept.read,
        logosFailed: kept.failed,
        ms: now().getTime() - started.getTime(),
      })

      return true
    } finally {
      await store.release()
    }
  }

  return function refresh() {
    running ??= run().finally(() => {
      running = null
    })

    return running
  }
}

/** Whether the stored catalog is missing or a day old. */
export async function catalogRefreshDue(store: CatalogStore, now: number) {
  const kept = await store.read()

  return !kept || now - kept.readAt.getTime() >= CATALOG_REFRESH_MS
}

/**
 * The daily refresh: on start, when the stored catalog is missing or a day old, and checked every
 * hour after. Returns a stop function.
 */
export function startCatalogRefresh(
  enabled: () => boolean,
  refresh = createCatalogRefresh(),
  store: CatalogStore = mongoCatalogStore(),
  now = () => Date.now(),
) {
  const check = async () => {
    if (!enabled()) return
    try {
      if (await catalogRefreshDue(store, now())) await refresh()
    } catch (error) {
      logError('mexerica.composio_catalog.refresh_failed', error)
    }
  }
  const first = setTimeout(() => void check(), FIRST_CHECK_MS)
  const timer = setInterval(() => void check(), CHECK_EVERY_MS)

  first.unref()
  timer.unref()

  return () => {
    clearTimeout(first)
    clearInterval(timer)
  }
}

/** The daily refresh as this server is set up: on while the kept catalog is on. */
export function startComposioCatalogRefresh() {
  const flags = config.byos

  return startCatalogRefresh(
    () =>
      flags.mexericaComposioCatalog &&
      flags.mexericaComposioCatalogIndex &&
      Boolean(flags.composio.apiKey?.trim()),
    createCatalogRefresh({ logos: () => flags.mexericaComposioCatalogLogos }),
  )
}
