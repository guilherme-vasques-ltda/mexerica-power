import { expect, mock, test } from 'bun:test'

import { createComposioCatalog } from './composio-catalog'
import { createCatalogIndex } from './composio-catalog-index'
import { createCatalogRefresh } from './composio-catalog-refresh'
import { memoryCatalogStore } from './composio-catalog-store-testing'
import {
  createCustomToolkits,
  customAuthConfigId,
  customService,
  forgetCustomAuthConfig,
} from './composio-custom-toolkits'

const page = (items: unknown[]) => ({ items, next_cursor: null, total_pages: 1, current_page: 1 })

function custom(slug: string, fields: Record<string, unknown> = {}) {
  return {
    slug,
    name: slug.replace('custom_', 'Pomar '),
    type: 'custom',
    auth_schemes: [{ mode: 'DCR_OAUTH', discovery_url: 'https://mcp.pomar.example/.well-known' }],
    meta: { logo: 'https://logos.pomar.example/x.png' },
    ...fields,
  }
}

test('only shared custom toolkits that sign in through OAuth are offered, filed as yours', () => {
  expect(customService(custom('custom_pomar'))).toEqual([
    {
      slug: 'custom_pomar',
      name: 'Pomar pomar',
      description: '',
      logoUrl: 'https://logos.pomar.example/x.png',
      authState: 'composio_managed',
      category: 'yours',
    },
  ])
  expect(customService(custom('CUSTOM_POMAR_K7F2Q'))[0]?.slug).toBe('custom_pomar_k7f2q')
  expect(customService(custom('custom_key', { auth_schemes: ['API_KEY'] }))).toEqual([])
  expect(customService(custom('custom_open', { auth_schemes: [{ mode: 'NO_AUTH' }] }))).toEqual([])
  expect(customService(custom('notion'))).toEqual([])
  expect(customService(custom('custom_x', { type: 'native' }))).toEqual([])
  expect(customService(custom('custom_x', { auth_schemes: ['OAUTH2'] }))).toHaveLength(1)
  expect(
    customService(custom('custom_x', { meta: { logo: 'http://insecure.example/x.png' } }))[0]
      ?.logoUrl,
  ).toBeNull()
  expect(customService({ slug: 'custom_x' })).toEqual([])
})

test('the list is read once in five minutes, never with a user id, and nothing with the switch off', async () => {
  let clock = 0
  const request = mock((_method: string, _path: string) =>
    Promise.resolve(page([custom('custom_pomar')])),
  )
  const toolkits = createCustomToolkits(request, { now: () => clock })

  await toolkits.list()
  await toolkits.list()
  expect(request.mock.calls.map(([, path]) => path)).toEqual(['/toolkits?type=custom&limit=200'])
  clock = 6 * 60 * 1000
  await toolkits.list()
  expect(request).toHaveBeenCalledTimes(2)

  const off = mock(() => Promise.resolve(page([custom('custom_pomar')])))

  expect(await createCustomToolkits(off, { enabled: () => false }).list()).toEqual([])
  expect(off).not.toHaveBeenCalled()
})

test('a custom slug is found among them; an unknown one is not found and a failed read is a 503', async () => {
  const toolkits = createCustomToolkits(
    mock(() => Promise.resolve(page([custom('custom_pomar')]))),
    { enabled: () => true },
  )

  expect((await toolkits.find('custom_pomar')).name).toBe('Pomar pomar')
  await expect(toolkits.find('custom_other')).rejects.toMatchObject({ status: 404 })
  await expect(toolkits.find('notion')).rejects.toMatchObject({ status: 404 })
  const failing = createCustomToolkits(
    mock(() => Promise.reject(new Error('offline'))),
    {
      enabled: () => true,
    },
  )

  await expect(failing.find('custom_pomar')).rejects.toMatchObject({
    status: 503,
    code: 'composio_catalog_unavailable',
  })
})

test('the catalog finds a custom toolkit as a service, so it connects and lists its actions', async () => {
  const request = mock((_method: string, path: string) =>
    Promise.resolve(
      path.startsWith('/toolkits?type=custom') ? page([custom('custom_pomar')]) : page([]),
    ),
  )

  expect(await createComposioCatalog(request).findService('custom_pomar')).toMatchObject({
    slug: 'custom_pomar',
    authState: 'composio_managed',
  })
})

test('a custom toolkit connects through the oldest sign-in auth config the provider made for it', async () => {
  const request = mock((_method: string, path: string) =>
    Promise.resolve(
      path.includes('custom_signin')
        ? {
            items: [
              { id: 'ac_key', auth_scheme: 'API_KEY', created_at: '2026-01-01' },
              { id: 'ac_new', auth_scheme: 'DCR_OAUTH', created_at: '2026-03-01' },
              { id: 'ac_old', auth_scheme: 'DCR_OAUTH', created_at: '2026-02-01' },
            ],
          }
        : { items: [{ id: 'ac_key', auth_scheme: 'API_KEY' }] },
    ),
  )

  expect(await customAuthConfigId('custom_signin', request)).toBe('ac_old')
  expect(request.mock.calls[0]?.[1]).toBe('/auth_configs?toolkit_slug=custom_signin&limit=200')
  expect(request.mock.calls.every(([method]) => method === 'GET')).toBe(true)
  await expect(customAuthConfigId('custom_keyonly', request)).rejects.toMatchObject({
    status: 503,
    code: 'composio_auth_config_missing',
  })
})

test('a custom toolkit marked as private to one user is never offered', () => {
  expect(customService(custom('custom_mine', { access: 'user' }))).toEqual([])
  expect(customService(custom('custom_mine', { access: 'USER' }))).toEqual([])
  expect(customService(custom('custom_mine', { user_id: 'someone' }))).toEqual([])
  expect(customService(custom('custom_mine', { access: 'all', user_id: 'someone' }))).toEqual([])
  expect(customService(custom('custom_team', { access: 'all' }))).toHaveLength(1)
  expect(customService(custom('custom_team', { access: null, user_id: null }))).toHaveLength(1)
})

test('the kept auth config is read again once forgotten or after ten minutes', async () => {
  let current = 'ac_first'
  const request = mock(() =>
    Promise.resolve({ items: [{ id: current, auth_scheme: 'OAUTH2', created_at: '2026-01-01' }] }),
  )
  const start = 1_000_000

  expect(await customAuthConfigId('custom_cache', request, start)).toBe('ac_first')
  current = 'ac_second'
  expect(await customAuthConfigId('custom_cache', request, start + 60_000)).toBe('ac_first')
  expect(request).toHaveBeenCalledTimes(1)

  forgetCustomAuthConfig('custom_cache')
  expect(await customAuthConfigId('custom_cache', request, start + 60_000)).toBe('ac_second')
  expect(request).toHaveBeenCalledTimes(2)

  current = 'ac_third'
  expect(await customAuthConfigId('custom_cache', request, start + 11 * 60_000)).toBe('ac_third')
  expect(request).toHaveBeenCalledTimes(3)
  forgetCustomAuthConfig('custom_cache')
})

test('the whole catalog lists the custom toolkits first; failing to read them hides only them', async () => {
  const native = {
    slug: 'notion',
    name: 'Notion',
    type: 'native',
    auth_schemes: ['OAUTH2'],
    composio_managed_auth_schemes: ['OAUTH2'],
    meta: { description: 'x', logo: 'https://logos.pomar.example/n.png' },
  }
  const request = mock(() => Promise.resolve(page([native])))
  const store = memoryCatalogStore()

  await createCatalogRefresh({ request, store, wait: () => Promise.resolve() })()
  const own = createCustomToolkits(
    mock(() => Promise.resolve(page([custom('custom_pomar')]))),
    { enabled: () => true },
  )

  expect(
    (await createCatalogIndex(request, { custom: own, store })()).items.map(({ slug }) => slug),
  ).toEqual(['custom_pomar', 'notion'])

  const broken = createCustomToolkits(
    mock(() => Promise.reject(new Error('offline'))),
    {
      enabled: () => true,
    },
  )

  expect(
    (await createCatalogIndex(request, { custom: broken, store })()).items.map(({ slug }) => slug),
  ).toEqual(['notion'])
})
