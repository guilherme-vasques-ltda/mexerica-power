import {
  catalogUnavailable,
  parseCatalogCapabilities,
  parseCatalogConnections,
  parseCatalogPage,
} from '../../src/mexerica/composio/contract.ts'
import {
  catalogPageSearch,
  parseCatalogCounts,
} from '../../src/mexerica/composio/pages-contract.ts'
import { call } from '../atlas/client.ts'

import type { CatalogPageQuery } from '../../src/mexerica/composio/pages-contract.ts'
import type { SignedIn } from '../account-request.ts'

export const teamPath = (teamId: string) =>
  `/teams/${encodeURIComponent(teamId)}/composio-connections`

async function unlessUnavailable<T>(read: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await read()
  } catch (err) {
    if (catalogUnavailable(err)) return fallback
    throw err
  }
}

export function readCatalogCapabilities(account?: SignedIn) {
  return unlessUnavailable(
    async () =>
      parseCatalogCapabilities(
        await call('GET', '/composio-catalog/capabilities', undefined, {
          account,
          noRedirect: true,
        }),
      ),
    { catalog: false, connections: false },
  )
}

export function listCatalogServices(query: {
  q?: string
  cursor?: string
  team?: string
  all?: true
}) {
  const params = new URLSearchParams()

  if (query.q?.trim()) params.set('q', query.q.trim().slice(0, 120))
  if (query.cursor) params.set('cursor', query.cursor)
  if (query.team) params.set('team', query.team)
  if (query.all) params.set('all', '1')
  const search = params.size ? `?${params.toString()}` : ''

  return unlessUnavailable(
    async () => parseCatalogPage(await call('GET', `/composio-catalog/services${search}`)),
    { items: [], nextCursor: null },
  )
}

export function listCatalogPage(query: CatalogPageQuery) {
  return unlessUnavailable(
    async () =>
      parseCatalogPage(await call('GET', `/composio-catalog/pages${catalogPageSearch(query)}`)),
    { items: [], nextCursor: null },
  )
}

export function readCatalogCounts(query: Omit<CatalogPageQuery, 'cursor' | 'category'>) {
  return unlessUnavailable(
    async () =>
      parseCatalogCounts(await call('GET', `/composio-catalog/counts${catalogPageSearch(query)}`)),
    null,
  )
}

export function listCatalogConnections(teamId: string) {
  return unlessUnavailable(
    async () => parseCatalogConnections(await call('GET', teamPath(teamId))),
    null,
  )
}
