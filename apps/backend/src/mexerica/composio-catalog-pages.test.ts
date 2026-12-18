import { expect, test } from 'bun:test'

import {
  catalogCounts,
  catalogPage,
  catalogPageQuery,
  catalogPageSize,
} from './composio-catalog-pages'

type State = 'composio_managed' | 'personal_key' | 'needs_setup'

const service = (slug: string, category?: string, authState: State = 'composio_managed') => ({
  slug,
  name: slug.charAt(0).toUpperCase() + slug.slice(1),
  description: '',
  logoUrl: null,
  authState,
  ...(category ? { category } : {}),
})
const order = ['messaging', 'social', 'media']
const query = (raw: Record<string, string> = {}) =>
  catalogPageQuery.parse({ order: order.join(','), ...raw })

const catalog = [
  service('tiktok', 'social'),
  service('instagram', 'social'),
  service('slack', 'messaging'),
  service('vimeo', 'media'),
  service('quantum'),
  service('servers', 'infrastructure'),
  service('keyed', 'social', 'personal_key'),
  service('pending', 'social', 'needs_setup'),
]

test('the counts hold every category at once, with the unplaced ones under more', () => {
  expect(catalogCounts(catalog, query(), false)).toEqual({
    total: 6,
    categories: { social: 2, messaging: 1, media: 1, more: 2 },
  })
  expect(catalogCounts(catalog, query(), true).categories.social).toBe(3)
})

test('the search and the hidden services count and list the same way', () => {
  expect(catalogCounts(catalog, query({ q: 'TIK', hide: 'slack' }), false)).toEqual({
    total: 1,
    categories: { social: 1 },
  })
  expect(catalogPage(catalog, query({ q: 'tik' }), false).items.map(({ slug }) => slug)).toEqual([
    'tiktok',
  ])
  expect(
    catalogCounts(catalog, query({ hide: 'slack,vimeo' }), false).categories,
  ).not.toHaveProperty('messaging')
})

test('only the services asked for, when asked; an empty list holds none', () => {
  expect(catalogCounts(catalog, query({ only: 'slack,vimeo' }), false)).toEqual({
    total: 2,
    categories: { messaging: 1, media: 1 },
  })
  expect(catalogCounts(catalog, query({ only: '' }), false).total).toBe(0)
  expect(
    catalogPage(catalog, query({ only: 'tiktok' }), false).items.map(({ slug }) => slug),
  ).toEqual(['tiktok'])
})

test('a category page lists only it, by name; with none, every category in the app order', () => {
  expect(
    catalogPage(catalog, query({ category: 'social' }), false).items.map(({ slug }) => slug),
  ).toEqual(['instagram', 'tiktok'])
  expect(
    catalogPage(catalog, query({ category: 'more' }), false).items.map(({ slug }) => slug),
  ).toEqual(['quantum', 'servers'])
  expect(catalogPage(catalog, query(), false).items.map(({ slug }) => slug)).toEqual([
    'slack',
    'instagram',
    'tiktok',
    'vimeo',
    'quantum',
    'servers',
  ])
  expect(catalogPage(catalog, query({ category: 'social' }), false).items[0]).toMatchObject({
    slug: 'instagram',
    description: '',
  })
})

test('pages follow the cursor to the last one, and never list a service that needs setup', () => {
  const many = Array.from({ length: catalogPageSize * 2 + 5 }, (_, i) =>
    service(`s${String(i).padStart(3, '0')}`, 'social'),
  )
  const first = catalogPage(
    [...many, service('pending', 'social', 'needs_setup')],
    query({ category: 'social' }),
    false,
  )
  const second = catalogPage(
    many,
    query({ category: 'social', cursor: first.nextCursor ?? '' }),
    false,
  )
  const last = catalogPage(
    many,
    query({ category: 'social', cursor: second.nextCursor ?? '' }),
    false,
  )

  expect(first.items).toHaveLength(catalogPageSize)
  expect(first.nextCursor).toBe(String(catalogPageSize))
  expect(last.items).toHaveLength(5)
  expect(last.nextCursor).toBeNull()
  expect(
    [...first.items, ...second.items, ...last.items].some(({ slug }) => slug === 'pending'),
  ).toBe(false)
})

test('a malformed query is refused', () => {
  for (const raw of [
    { category: 'Social!' },
    { cursor: '-1' },
    { cursor: 'abc' },
    { hide: 'ok,BAD SLUG' },
    { order: Array.from({ length: 41 }, () => 'social').join(',') },
  ]) {
    expect(catalogPageQuery.safeParse(raw).success).toBe(false)
  }
})
