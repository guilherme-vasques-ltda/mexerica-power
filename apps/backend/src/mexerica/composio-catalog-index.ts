import { config } from '@/config'
import { composioRequest } from '@/lib/composio'
import { AppError } from '@/lib/errors'

import { lookupSize, pageSchema, service, toolkitSchema } from './composio-catalog'
import { createCustomToolkits } from './composio-custom-toolkits'
import { migratedCatalogToolkits } from './composio-google-toolkits'

const freshMs = 6 * 60 * 60 * 1000
const keptMs = 7 * 24 * 60 * 60 * 1000
const maxPages = 10

/**
 * The whole catalog in one list, read page by page from the provider and kept here. A list read
 * in the last 6 hours is answered as is; an older one, up to 7 days, is answered at once while a
 * fresh one is read behind it; with none, the answer waits for the read. Only one read runs at a
 * time, and a failed one keeps the list there was.
 */
export function createCatalogIndex(
  request = composioRequest<unknown>,
  options: {
    genericKeys?: () => boolean
    migrated?: () => readonly string[]
    now?: () => number
    custom?: ReturnType<typeof createCustomToolkits>
  } = {},
) {
  const custom = options.custom ?? createCustomToolkits(request)
  const genericKeys = options.genericKeys ?? (() => config.byos.mexericaComposioGenericKeys)
  const migrated = options.migrated ?? (() => migratedCatalogToolkits())
  const now = options.now ?? Date.now

  type Item = ReturnType<typeof service>[number]
  let index: { page: { items: Item[]; nextCursor: null }; readAt: number } | null = null
  let reading: Promise<{ items: Item[]; nextCursor: null }> | null = null

  async function readAll() {
    const items: Item[] = []
    let cursor: string | null = null

    for (let read = 0; read < maxPages; read++) {
      const params = new URLSearchParams({ type: 'native', limit: String(lookupSize) })

      if (cursor) params.set('cursor', cursor)
      const page = pageSchema(toolkitSchema, lookupSize).parse(
        await request('GET', `/toolkits?${params.toString()}`),
      )

      items.push(
        ...page.items.flatMap((row) =>
          service(row, genericKeys(), migrated()).map((item) => ({ ...item, description: '' })),
        ),
      )
      cursor = page.next_cursor
      if (!cursor) return { items, nextCursor: null }
    }
    throw new Error('The catalog has more pages than expected')
  }

  function refresh() {
    reading ??= readAll()
      .then((page) => {
        index = { page, readAt: now() }

        return page
      })
      .finally(() => {
        reading = null
      })

    return reading
  }

  async function nativeIndex() {
    const age = index ? now() - index.readAt : Infinity

    if (index && age < freshMs) return index.page
    if (index && age < keptMs) {
      refresh().catch(() => {})

      return index.page
    }
    try {
      return await refresh()
    } catch (error) {
      if (error instanceof AppError && error.code === 'composio_rate_limited') {
        throw new AppError(429, 'composio_catalog_rate_limited', 'The Composio catalog is busy')
      }
      throw new AppError(503, 'composio_catalog_unavailable', 'Could not read the Composio catalog')
    }
  }

  /** The project's own toolkits first, read apart (kept 5 minutes): a failure there hides only them. */
  return async function listIndex() {
    const [own, page] = await Promise.all([custom.list().catch(() => []), nativeIndex()])

    return { items: [...own, ...page.items], nextCursor: null }
  }
}
