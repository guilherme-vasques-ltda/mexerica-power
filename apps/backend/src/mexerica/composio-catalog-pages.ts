import { z } from 'zod'

import { toolkitSlug } from './composio-catalog'

/**
 * The catalog the server keeps, read a page at a time by one category, with the counts of every
 * category in one light answer: the apps show the right totals at once and load the cards as the
 * person scrolls, without downloading the whole list.
 */

export const catalogPageSize = 40

/** The most services a category preview takes from each category. */
export const catalogPreviewMax = 24

/** The services no category takes, and the ones in a category the app has no place for. */
const REST = 'more'

const list = <T extends z.ZodType<unknown, string>>(item: T, max: number) =>
  z
    .string()
    .max(4000)
    .optional()
    .transform((value) => (value ? value.split(',').filter(Boolean) : []))
    .pipe(z.array(item).max(max))

export const catalogPageQuery = z.object({
  q: z.string().trim().max(120).optional(),
  /** One of the app's categories, or `more`; none reads every category, in `order`. */
  category: z
    .string()
    .regex(/^[a-z-]{1,40}$/u)
    .optional(),
  /** The app's categories in the order it shows them; any other one counts as `more`. */
  order: list(z.string().regex(/^[a-z-]{1,40}$/u), 40),
  /** Services the app shows in a card of its own, left out of the list and the counts. */
  hide: list(toolkitSlug, 200),
  /** Only these services (the member's connected or shared ones); absent for every service. */
  only: z
    .string()
    .max(20_000)
    .optional()
    .transform((value) => (value === undefined ? undefined : value.split(',').filter(Boolean)))
    .pipe(z.array(toolkitSlug).max(1000).optional()),
  cursor: z
    .string()
    .regex(/^\d{1,6}$/u)
    .optional(),
  /**
   * The first few services of each category in one answer, for the grid's first look; read only
   * with no category picked. A server from before it ignores it and sends the first page.
   */
  per: z.coerce.number().int().min(1).max(catalogPreviewMax).optional(),
})
type PageQuery = z.infer<typeof catalogPageQuery>

type Service = {
  slug: string
  name: string
  authState: 'composio_managed' | 'personal_key' | 'needs_setup'
  category?: string
}

/** The services a member can connect that match the search, each with the category it sits in. */
function view<S extends Service>(
  items: readonly S[],
  query: Pick<PageQuery, 'q' | 'order' | 'hide' | 'only'>,
  genericKeys: boolean,
) {
  const only = query.only && new Set(query.only)
  const terms = (query.q ?? '').toLowerCase().split(/\s+/u).filter(Boolean)
  const hidden = new Set(query.hide)
  const placed = new Set(query.order)

  return items
    .filter(
      (item) =>
        (item.authState === 'composio_managed' ||
          (genericKeys && item.authState === 'personal_key')) &&
        !hidden.has(item.slug) &&
        (!only || only.has(item.slug)) &&
        terms.every((term) => `${item.name} ${item.slug}`.toLowerCase().includes(term)),
    )
    .map((item) => ({
      item,
      place: item.category && placed.has(item.category) ? item.category : REST,
    }))
}

/** How many services each category holds for the search, and all of them together. */
export function catalogCounts(
  items: readonly Service[],
  query: Pick<PageQuery, 'q' | 'order' | 'hide' | 'only'>,
  genericKeys: boolean,
) {
  const categories: Record<string, number> = {}
  const shown = view(items, query, genericKeys)

  for (const { place } of shown) categories[place] = (categories[place] ?? 0) + 1

  return { total: shown.length, categories }
}

/** One page of a category, or of every category in the app's order, each sorted by name. */
export function catalogPage<S extends Service>(
  items: readonly S[],
  query: PageQuery,
  genericKeys: boolean,
) {
  const rank = new Map([...query.order, REST].map((id, index) => [id, index]))
  const start = Number(query.cursor ?? 0)
  const shown = view(items, query, genericKeys)
    .filter(({ place }) => query.category === undefined || place === query.category)
    .sort(
      (a, b) =>
        (rank.get(a.place) ?? rank.size) - (rank.get(b.place) ?? rank.size) ||
        a.item.name.localeCompare(b.item.name),
    )

  if (query.per !== undefined && query.category === undefined) {
    const taken = new Map<string, number>()

    return {
      items: shown
        .filter(({ place }) => {
          const count = (taken.get(place) ?? 0) + 1

          taken.set(place, count)

          return count <= (query.per ?? 0)
        })
        .map(({ item }) => item),
      nextCursor: null,
    }
  }
  const next = start + catalogPageSize

  return {
    items: shown.slice(start, next).map(({ item }) => item),
    nextCursor: next < shown.length ? String(next) : null,
  }
}
