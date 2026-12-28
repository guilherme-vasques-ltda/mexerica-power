import { expect, mock, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

import { createComposioCatalog } from './composio-catalog'
import { createCatalogIndex, keptLogoUrl } from './composio-catalog-index'
import { fetchProviderLogo, logoSource } from './composio-catalog-logos'
import { createCatalogRefresh, readProviderCatalog } from './composio-catalog-refresh'
import { createComposioCatalogRoutes } from './composio-catalog-routes'
import { memoryCatalogStore } from './composio-catalog-store-testing'
import { DAILY_REFRESH_MS, dailyRefreshDue } from './daily-refresh'

import type { StoredLogo } from './composio-catalog-store'

const noWait = () => Promise.resolve()
const row = (slug: string, meta: Record<string, unknown> = {}) => ({
  slug,
  name: slug,
  type: 'native',
  auth_schemes: ['OAUTH2'],
  composio_managed_auth_schemes: ['OAUTH2'],
  meta: {
    description: 'Example',
    logo: `https://logos.composio.dev/api/${slug}`,
    categories: [],
    ...meta,
  },
})
const page = (items: unknown[], next_cursor: string | null = null) => ({ items, next_cursor })
const logo = (url: string): StoredLogo => ({
  tone: url.endsWith('/intercom') ? 'dark' : url.endsWith('/mapflow') ? 'light' : null,
  url,
  version: 'abcdef0123456789',
  contentType: 'image/svg+xml',
  data: new TextEncoder().encode('<svg/>'),
})

test('a bad row is left out and counted, and a null description or logo reads as empty', async () => {
  const request = mock(() =>
    Promise.resolve(
      page([
        row('notion'),
        { slug: 'broken', name: 1 },
        row('linear', { description: null, logo: null }),
        row('notion'),
      ]),
    ),
  )

  const read = await readProviderCatalog(request, noWait)

  expect(read.skipped).toBe(1)
  expect(read.rows.map(({ slug }) => slug)).toEqual(['notion', 'linear'])
  expect(read.rows[1]?.meta).toMatchObject({ description: '', logo: '' })
})

test('a page that fails is tried again, and one that keeps failing fails the read', async () => {
  let calls = 0
  const flaky = mock(() => {
    calls++

    return calls === 1 ? Promise.reject(new Error('slow')) : Promise.resolve(page([row('notion')]))
  })

  expect((await readProviderCatalog(flaky, noWait)).rows).toHaveLength(1)
  expect(calls).toBe(2)

  const down = mock(() => Promise.reject(new Error('down')))

  await expect(readProviderCatalog(down, noWait)).rejects.toThrow('down')
  expect(down).toHaveBeenCalledTimes(3)
  await expect(readProviderCatalog(() => Promise.resolve(page([])), noWait)).rejects.toThrow(
    'empty',
  )
})

test('only one refresh runs: a second instance holding the lease skips it', async () => {
  const store = memoryCatalogStore()
  const request = mock(() => Promise.resolve(page([row('notion')])))
  const refresh = createCatalogRefresh({
    request,
    store,
    wait: noWait,
    readLogo: () => Promise.reject(new Error('off')),
  })

  store.leaseUntil = new Date(Date.now() + 60_000)
  expect(await refresh()).toBe(false)
  expect(request).not.toHaveBeenCalled()

  store.leaseUntil = null
  const [first, second] = [refresh(), refresh()]

  expect(first).toBe(second)
  expect(await first).toBe(true)
  expect(request).toHaveBeenCalledTimes(1)
  expect(store.leaseUntil).toBeNull()
})

test('logos are read once from the provider host, kept, dropped with their service, and served', async () => {
  const store = memoryCatalogStore()
  let rows = [row('notion'), row('elsewhere', { logo: 'https://example.com/logo.png' })]
  const readLogo = mock((url: string) => Promise.resolve(logo(url)))
  const request = mock(() => Promise.resolve(page(rows)))
  const refresh = createCatalogRefresh({ request, store, readLogo, wait: noWait })

  await refresh()
  await refresh()
  expect(readLogo.mock.calls.map(([url]) => url)).toEqual(['https://logos.composio.dev/api/notion'])

  const listIndex = createCatalogIndex(request, {
    store,
    refresh,
    logoBase: () => 'https://api.example.test/',
  })
  const items = (await listIndex()).items

  expect(items.find(({ slug }) => slug === 'notion')?.logoUrl).toBe(
    'https://api.example.test/composio-catalog/logos/notion?v=abcdef0123456789',
  )
  expect(items.find(({ slug }) => slug === 'elsewhere')?.logoUrl).toBe(
    'https://example.com/logo.png',
  )

  const flags = {
    mexericaComposioCatalog: true,
    mexericaComposioCatalogIndex: true,
    mexericaComposioCatalogLogos: true,
    composio: { apiKey: 'fixture-configured' },
  }
  const app = new Hono()
  const routes = createComposioCatalogRoutes(
    flags,
    createComposioCatalog(request),
    undefined,
    listIndex,
    store,
  )

  routes.onError(errorHandler)
  app.route('/composio-catalog', routes)

  const served = await app.request('/composio-catalog/logos/notion?v=abcdef0123456789')

  expect(served.status).toBe(200)
  expect(served.headers.get('content-type')).toBe('image/svg+xml')
  expect(served.headers.get('cache-control')).toContain('immutable')
  expect(served.headers.get('content-security-policy')).toContain('sandbox')
  expect(served.headers.get('x-content-type-options')).toBe('nosniff')
  expect(await served.text()).toBe('<svg/>')
  expect((await app.request('/composio-catalog/logos/elsewhere')).status).toBe(404)
  expect((await app.request('/composio-catalog/logos/Bad%20Slug')).status).toBe(404)

  const off = new Hono()
  const offRoutes = createComposioCatalogRoutes(
    { ...flags, mexericaComposioCatalogLogos: false },
    createComposioCatalog(request),
    undefined,
    listIndex,
    store,
  )

  offRoutes.onError(errorHandler)
  off.route('/composio-catalog', offRoutes)
  expect((await off.request('/composio-catalog/logos/notion')).status).toBe(404)

  rows = [row('elsewhere', { logo: 'https://example.com/logo.png' })]
  await refresh()
  expect(await store.readLogo('notion')).toBeNull()
})

test('the address of a logo that disappears on one theme names it, and only then', async () => {
  const store = memoryCatalogStore()
  const request = () => Promise.resolve(page([row('notion'), row('intercom'), row('mapflow')]))
  const refresh = createCatalogRefresh({
    request,
    store,
    readLogo: (url) => Promise.resolve(logo(url)),
    wait: noWait,
  })

  await refresh()
  const { items } = await createCatalogIndex(request, {
    store,
    refresh,
    logoBase: () => 'https://api.example.test',
  })()

  expect(items.map(({ logoUrl }) => logoUrl)).toEqual([
    'https://api.example.test/composio-catalog/logos/notion?v=abcdef0123456789',
    'https://api.example.test/composio-catalog/logos/intercom?v=abcdef0123456789&tone=dark',
    'https://api.example.test/composio-catalog/logos/mapflow?v=abcdef0123456789&tone=light',
  ])
})

test('a kept logo address needs this server on https', () => {
  expect(keptLogoUrl('notion', 'v1', 'http://api.example.test')).toBeNull()
  expect(keptLogoUrl('notion', 'v1', undefined)).toBeNull()
  expect(keptLogoUrl('notion', 'v1', 'https://api.example.test')).toBe(
    'https://api.example.test/composio-catalog/logos/notion?v=v1',
  )
})

test('logos come only from the provider logo host, as small images, with no redirect', async () => {
  for (const url of [
    'http://logos.composio.dev/api/notion',
    'https://logos.composio.dev.evil.example/api/notion',
    'https://user:pw@logos.composio.dev/api/notion',
    'https://logos.composio.dev:8443/api/notion',
    'https://example.com/logo.png',
  ]) {
    expect(logoSource(url)).toBeNull()
  }

  const inits: (RequestInit | undefined)[] = []
  const answer =
    (body: string | Uint8Array, type: string, status = 200) =>
    (_url: string | URL | Request, init?: RequestInit) => {
      inits.push(init)

      return Promise.resolve(new Response(body, { status, headers: { 'content-type': type } }))
    }
  const svg = answer('<svg/>', 'image/svg+xml; charset=utf-8') as typeof fetch
  const kept = await fetchProviderLogo('https://logos.composio.dev/api/notion', svg)

  expect(kept).toMatchObject({ contentType: 'image/svg+xml', version: expect.any(String) })
  expect(inits[0]).toMatchObject({ redirect: 'error' })
  await expect(
    fetchProviderLogo(
      'https://logos.composio.dev/api/notion',
      answer('<html/>', 'text/html') as typeof fetch,
    ),
  ).rejects.toThrow('not an image')
  await expect(
    fetchProviderLogo(
      'https://logos.composio.dev/api/notion',
      answer(new Uint8Array(300 * 1024), 'image/png') as typeof fetch,
    ),
  ).rejects.toThrow('too large')
  await expect(
    fetchProviderLogo(
      'https://logos.composio.dev/api/notion',
      answer('', 'image/png', 404) as typeof fetch,
    ),
  ).rejects.toThrow('404')
  await expect(fetchProviderLogo('https://example.com/logo.png', svg)).rejects.toThrow(
    'provider logo host',
  )
})

test('the daily check finds a missing or day-old copy due, and a fresher one not', async () => {
  const store = memoryCatalogStore()
  const clock = 1_000_000

  expect(await dailyRefreshDue(store, clock)).toBe(true)
  await store.save([], new Date(clock))
  expect(await dailyRefreshDue(store, clock + DAILY_REFRESH_MS - 1)).toBe(false)
  expect(await dailyRefreshDue(store, clock + DAILY_REFRESH_MS)).toBe(true)
})
