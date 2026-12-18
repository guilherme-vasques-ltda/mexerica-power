/**
 * The catalog read a page at a time by category, with every category's count in one light answer
 * (`composioCatalogPages`). A server without it gets the whole list as before.
 */

export type CatalogPageQuery = {
  q?: string
  /** One of the grid's categories, or `more`; none reads every category in `order`. */
  category?: string
  /** The grid's categories in the order it shows them. */
  order: readonly string[]
  /** Services the grid shows in a card of its own. */
  hide: readonly string[]
  /** Only these services; absent for every one. */
  only?: readonly string[]
  cursor?: string
  /** The first this many services of every category, in one answer (`preview`). */
  per?: number
}

export type CatalogCounts = { total: number; categories: Record<string, number> }

const count = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0

export function parseCatalogCounts(value: unknown): CatalogCounts {
  const body = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const raw =
    body.categories && typeof body.categories === 'object'
      ? (body.categories as Record<string, unknown>)
      : {}

  return {
    total: count(body.total),
    categories: Object.fromEntries(
      Object.entries(raw).flatMap(([id, n]) =>
        /^[a-z-]{1,40}$/u.test(id) ? [[id, count(n)]] : [],
      ),
    ),
  }
}

/** The query string the server reads for a page or the counts. */
export function catalogPageSearch(query: Omit<CatalogPageQuery, 'cursor'> & { cursor?: string }) {
  const params = new URLSearchParams()

  if (query.q?.trim()) params.set('q', query.q.trim().slice(0, 120))
  if (query.category) params.set('category', query.category)
  if (query.order.length) params.set('order', query.order.join(','))
  if (query.hide.length) params.set('hide', query.hide.join(','))
  if (query.only) params.set('only', query.only.join(','))
  if (query.cursor) params.set('cursor', query.cursor)
  if (query.per) params.set('per', String(query.per))

  return params.size ? `?${params.toString()}` : ''
}
