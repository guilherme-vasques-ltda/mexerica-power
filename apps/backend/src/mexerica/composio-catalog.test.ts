import { expect, mock, spyOn, test } from 'bun:test'
import { Hono } from 'hono'

import { config } from '@/config'
import { AppError, errorHandler, notFoundHandler } from '@/lib/errors'
import { hashToken } from '@/lib/oauth/tokens'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { health } from '@/routes/health'

import { createComposioCatalog } from './composio-catalog'
import { createCatalogIndex } from './composio-catalog-index'
import { createCatalogRefresh } from './composio-catalog-refresh'
import { createComposioCatalogRoutes } from './composio-catalog-routes'
import { memoryCatalogStore } from './composio-catalog-store-testing'

import type { db } from '@/lib/db'

useReservedBoundary(noReservedBots)

const base = '/composio-catalog'
const bearer = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } })
const auth = bearer('catalog-test-session')
const cliToken = 'nup_catalog-fixture'
const user = { id: '64b5f1c2e4b0a1d2c3e4f5aa' }
const headers = { next_cursor: null, total_pages: 1, current_page: 1, total_items: 1 }

useDb({
  db: () => ({
    collection: (name: string) => ({
      findOne: ({ secretHash }: { secretHash: string }) =>
        Promise.resolve(
          name === 'cli_tokens' && secretHash === hashToken(cliToken)
            ? {
                _id: { toHexString: () => 'cli-fixture-id' },
                userId: user.id,
                kind: 'personal',
                name: 'Test terminal',
                createdAt: new Date(),
                lastUsedAt: new Date(),
              }
            : null,
        ),
    }),
  }),
})

useIdentity({
  authenticateToken: (token) => {
    if (token === 'catalog-test-session') {
      return Promise.resolve({ user, sessionId: 'fixture-sign-in' })
    }
    if (token === 'catalog-test-run') return Promise.resolve({ user, agentRun: true })

    return Promise.resolve(null)
  },
  getNuphosUserForCredential: () => Promise.resolve(user),
})

function toolkit(slug: string, fields: Record<string, unknown> = {}) {
  return {
    slug,
    name: slug,
    app: slug,
    type: 'native',
    toolkit_type: 'api',
    auth_schemes: ['OAUTH2'],
    composio_managed_auth_schemes: ['OAUTH2'],
    no_auth: false,
    meta: { description: 'Example integration', logo: 'https://example.com/logo.png' },
    ...fields,
  }
}

function tool(slug: string, parent: string, noAuth = false) {
  return {
    slug,
    name: 'Find records',
    description: 'Find records by title',
    toolkit: { slug: parent, name: parent, logo: 'https://example.com/logo.png' },
    input_parameters: { type: 'object', properties: { title: { type: 'string' } } },
    no_auth: noAuth,
  }
}

function setup(
  request = mock((_method: string, _path: string): Promise<unknown> =>
    Promise.resolve({ ...headers, items: [] }),
  ),
  flags: Parameters<typeof createComposioCatalogRoutes>[0] = {
    mexericaComposioCatalog: true,
    composio: { apiKey: 'fixture-configured' },
  },
) {
  const app = new Hono()
  const store = memoryCatalogStore()
  const refresh = createCatalogRefresh({ request, store, wait: () => Promise.resolve() })
  const routes = createComposioCatalogRoutes(
    flags,
    createComposioCatalog(request),
    undefined,
    createCatalogIndex(request, { store, refresh }),
    store,
  )

  routes.onError(errorHandler)
  app.route(base, routes)
  app.notFound(notFoundHandler)

  return { app, request, warm: refresh }
}

test.each([
  { mexericaComposioCatalog: false, composio: { apiKey: 'fixture-configured' } },
  { mexericaComposioCatalog: true, composio: {} },
  { mexericaComposioCatalog: true, composio: { apiKey: '   ' } },
])('a disabled or unconfigured catalog stays unadvertised and cannot be queried', async (flags) => {
  const { app, request } = setup(undefined, flags)

  const capabilities = await app.request(`${base}/capabilities`, auth)

  expect(capabilities.headers.get('cache-control')).toBe('no-store')
  expect(await capabilities.json()).toEqual({})
  for (const path of ['/services', '/services/notion/actions']) {
    const response = await app.request(base + path, auth)

    expect(response.status).toBe(404)
    expect(await response.json()).toMatchObject({ error: { code: 'composio_catalog_disabled' } })
  }
  expect(request).not.toHaveBeenCalled()
})

test('version skew preserves the old route and uses the standard missing capability response', async () => {
  const oldServer = new Hono()

  oldServer.route('/health', health)
  oldServer.notFound(notFoundHandler)
  const path = `${base}/capabilities`
  const legacyResponse = await oldServer.request(path, auth)
  const { app, request } = setup()

  app.route('/health', health)

  const response = await app.request(path, auth)

  expect(legacyResponse.status).toBe(404)
  expect(await legacyResponse.json()).toMatchObject({ error: { code: 'route_not_found' } })
  expect(await response.json()).toMatchObject({ composioCatalog: true })
  for (const server of [oldServer, app]) {
    const probe = await server.request('/health')

    expect(probe.status).toBe(200)
    expect(await probe.json()).toMatchObject({ status: 'ok' })
  }
  expect(request).not.toHaveBeenCalled()
})

test('all catalog routes require a session and only expose GET', async () => {
  const { app, request } = setup()

  for (const path of ['/capabilities', '/services', '/services/notion/actions']) {
    expect((await app.request(base + path)).status).toBe(401)
    expect((await app.request(base + path, { ...auth, method: 'POST' })).status).toBe(404)
  }
  expect(request).not.toHaveBeenCalled()
})

test.each([cliToken, 'catalog-test-run'])(
  'a valid non-session credential cannot read any enabled catalog route (%s)',
  async (token) => {
    const { app, request } = setup()

    for (const path of ['/capabilities', '/services', '/services/notion/actions']) {
      const response = await app.request(base + path, bearer(token))

      expect(response.status).toBe(403)
      expect(await response.json()).toMatchObject({ error: { code: 'session_required' } })
    }
    expect(request).not.toHaveBeenCalled()
  },
)

const legacy = ['gmail', 'googledrive', 'googlecalendar', 'trello', 'figma', 'supabase', 'vercel']

test('search projects the three auth states and filters existing, paused and no-auth services', async () => {
  const { app, request } = setup(
    mock((_method: string, path: string) =>
      Promise.resolve(
        path.includes('cursor=cGFnZToy')
          ? { ...headers, items: [], next_cursor: null }
          : {
              ...headers,
              items: [
                toolkit('notion', {
                  auth_schemes: ['API_KEY', 'OAUTH2'],
                  meta: {
                    description: 'Find notes through Composio',
                    logo: 'https://example.com/logo.png',
                  },
                }),
                toolkit('resend', { auth_schemes: ['api_key'], composio_managed_auth_schemes: [] }),
                toolkit('example-key', {
                  auth_schemes: ['API_KEY'],
                  composio_managed_auth_schemes: [],
                }),
                toolkit('example-token', {
                  auth_schemes: ['BEARER_TOKEN'],
                  composio_managed_auth_schemes: [],
                }),
                toolkit('custom-oauth', {
                  composio_managed_auth_schemes: [],
                  auth_guide_url: 'not exposed',
                }),
                ...legacy.map((slug) => toolkit(slug)),
                toolkit('no-auth', { no_auth: true }),
                toolkit('explicit-no-auth', { auth_schemes: ['no_auth'] }),
                toolkit('managed-no-auth', { composio_managed_auth_schemes: ['no_auth'] }),
                toolkit('unknown-auth', { auth_schemes: [], composio_managed_auth_schemes: [] }),
                toolkit('project-mcp', { type: 'custom' }),
              ],
              next_cursor: 'cGFnZToy',
            },
      ),
    ),
  )
  const response = await app.request(
    `${base}/services?q=project%26sort_by%3Dusage&cursor=cDE%3D`,
    auth,
  )
  const data = (await response.json()) as {
    items: Record<string, unknown>[]
    nextCursor: string | null
  }

  expect(response.status).toBe(200)
  expect(data.nextCursor).toBeNull()
  expect(data.items.map(({ slug, authState }) => [slug, authState])).toEqual([
    ['notion', 'composio_managed'],
    ['resend', 'personal_key'],
    ['example-key', 'personal_key'],
    ['example-token', 'personal_key'],
    ['custom-oauth', 'needs_setup'],
  ])
  expect(data.items[0]).toEqual({
    slug: 'notion',
    name: 'notion',
    description: 'Find notes through Mexerica Plugins',
    logoUrl: 'https://example.com/logo.png',
    authState: 'composio_managed',
  })
  expect(request).toHaveBeenCalledWith(
    'GET',
    '/toolkits?type=native&limit=25&search=project%26sort_by%3Dusage&cursor=cDE%3D',
  )
})

test('a service carries our category only when the provider gives a mapped one (MEP-288)', async () => {
  const meta = (categories: unknown) => ({
    meta: {
      description: 'Example integration',
      logo: 'https://example.com/logo.png',
      categories,
    },
  })
  const { app, request } = setup(
    mock(() =>
      Promise.resolve({
        ...headers,
        items: [
          toolkit('hubspot', meta([{ id: 'crm', name: 'CRM' }, 'AI & Machine Learning'])),
          toolkit('quantum', meta(['Quantum Things'])),
          toolkit('odd-shape', meta({ id: 'crm' })),
          toolkit('plain'),
        ],
      }),
    ),
  )
  const response = await app.request(`${base}/services?q=hub`, auth)
  const data = (await response.json()) as { items: Record<string, unknown>[] }

  expect(response.status).toBe(200)
  expect(data.items.map(({ slug, category }) => [slug, category])).toEqual([
    ['hubspot', 'sales'],
    ['quantum', undefined],
    ['odd-shape', undefined],
    ['plain', undefined],
  ])
  expect(data.items.slice(1).every((item) => !('category' in item))).toBe(true)
  expect(request).toHaveBeenCalledTimes(1)
  expect(request).toHaveBeenCalledWith('GET', '/toolkits?type=native&limit=25&search=hub')
})

test('a page short of 25 after hiding services is filled from the next pages', async () => {
  const pages: Record<string, { items: unknown[]; next_cursor: string | null }> = {
    '': {
      items: [...legacy.map((slug) => toolkit(slug)), ...[1, 2, 3].map((n) => toolkit(`a${n}`))],
      next_cursor: 'cDE',
    },
    cDE: { items: [toolkit('b1'), toolkit('gmail')], next_cursor: 'cDI' },
    cDI: { items: [toolkit('c1')], next_cursor: null },
  }
  const request = mock((_method: string, path: string) =>
    Promise.resolve({
      ...headers,
      ...pages[new URL(`https://x${path}`).searchParams.get('cursor') ?? ''],
    }),
  )
  const catalog = createComposioCatalog(request)
  const page = await catalog.listServices({})

  expect(page.items.map(({ slug }) => slug)).toEqual(['a1', 'a2', 'a3', 'b1', 'c1'])
  expect(page.nextCursor).toBeNull()
  expect(request).toHaveBeenCalledTimes(3)
})

test('a failed extra read keeps the services already read and the cursor to retry from', async () => {
  const request = mock((_method: string, path: string) =>
    new URL(`https://x${path}`).searchParams.get('cursor')
      ? Promise.reject(new AppError(429, 'composio_rate_limited', 'busy'))
      : Promise.resolve({
          ...headers,
          items: [toolkit('a1'), toolkit('gmail')],
          next_cursor: 'cDE',
        }),
  )
  const page = await createComposioCatalog(request).listServices({})

  expect(page.items.map(({ slug }) => slug)).toEqual(['a1'])
  expect(page.nextCursor).toBe('cDE')
})

test('every read of a filled page asks for the same page size', async () => {
  const request = mock((_method: string, path: string) =>
    Promise.resolve({
      ...headers,
      items: [toolkit('gmail')],
      next_cursor: path.includes('cursor') ? null : 'cDE',
    }),
  )

  await createComposioCatalog(request).listServices({})
  expect(
    request.mock.calls.map(([, path]) => new URL(`https://x${path}`).searchParams.get('limit')),
  ).toEqual(['25', '25'])
})

test('filling a short page stops at the page cap and hands back the last cursor', async () => {
  const request = mock((_method: string, path: string) => {
    const cursor = new URL(`https://x${path}`).searchParams.get('cursor') ?? 'p0'
    const next = `p${Number(cursor.slice(1)) + 1}`

    return Promise.resolve({ ...headers, items: [toolkit('gmail')], next_cursor: next })
  })
  const page = await createComposioCatalog(request).listServices({})

  expect(page).toEqual({ items: [], nextCursor: 'p4' })
  expect(request).toHaveBeenCalledTimes(4)
})

test('actions require a catalog service and stay scoped to its exact toolkit', async () => {
  const request = mock((_method: string, path: string) =>
    Promise.resolve(
      path.startsWith('/tools?')
        ? {
            ...headers,
            items: [
              {
                ...tool('NOTION_FIND', 'notion'),
                description: 'Search using Composio',
              },
              tool('OTHER_FIND', 'other'),
              tool('NOTION_WITHOUT_LOGIN', 'notion', true),
            ],
            next_cursor: 'cGFnZToy',
          }
        : {
            ...headers,
            items: [toolkit('notion'), toolkit('search-web', { no_auth: true })],
          },
    ),
  )
  const { app } = setup(request)

  for (const slug of legacy) {
    expect((await app.request(`${base}/services/${slug}/actions`, auth)).status).toBe(404)
  }
  expect(request).not.toHaveBeenCalled()
  expect((await app.request(`${base}/services/search-web/actions`, auth)).status).toBe(404)
  expect((await app.request(`${base}/services/no-match/actions`, auth)).status).toBe(404)
  expect(request.mock.calls.map(([, path]) => path.startsWith('/toolkits?'))).toEqual([true, true])

  const response = await app.request(`${base}/services/notion/actions?q=title&cursor=cDE%3D`, auth)

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({
    items: [
      {
        slug: 'NOTION_FIND',
        name: 'Find records',
        description: 'Search using Mexerica Plugins',
        inputSchema: { type: 'object', properties: { title: { type: 'string' } } },
      },
    ],
    nextCursor: 'cGFnZToy',
  })
  expect(request).toHaveBeenCalledWith(
    'GET',
    '/tools?toolkit_slug=notion&limit=25&query=title&cursor=cDE%3D',
  )
})

test('invalid queries and multi-toolkit slugs never reach Composio', async () => {
  const { app, request } = setup()

  expect((await app.request(`${base}/services/notion%2Cgmail/actions`, auth)).status).toBe(400)
  expect((await app.request(`${base}/services?cursor=bad%26limit%3D1000`, auth)).status).toBe(400)
  expect((await app.request(`${base}/services?q=${'q'.repeat(121)}`, auth)).status).toBe(400)
  expect(request).not.toHaveBeenCalled()
})

test('cache shares pending and fresh pages, but not a different search or an expired page', async () => {
  const { request } = setup()
  const catalog = createComposioCatalog(request)
  const clock = spyOn(Date, 'now').mockReturnValue(10)

  try {
    await Promise.all([
      catalog.listServices({ q: 'notion' }),
      catalog.listServices({ q: 'notion' }),
    ])
    await catalog.listServices({ q: 'notion' })
    expect(request).toHaveBeenCalledTimes(1)
    await catalog.listServices({ q: 'resend' })
    expect(request).toHaveBeenCalledTimes(2)
    clock.mockReturnValue(60_010)
    await catalog.listServices({ q: 'notion' })
    expect(request).toHaveBeenCalledTimes(3)
  } finally {
    clock.mockRestore()
  }
})

test('upstream errors and invalid data are sanitized and not cached', async () => {
  const request = mock((): Promise<unknown> => Promise.resolve({ ...headers, items: [] }))

  request
    .mockRejectedValueOnce(new AppError(400, 'composio_request_failed', 'private provider detail'))
    .mockResolvedValueOnce({ ...headers, items: [{ slug: 'broken' }] })
  const { app } = setup(request)

  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await app.request(`${base}/services`, auth)

    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({
      error: {
        code: 'composio_catalog_unavailable',
        message: 'Could not read the Mexerica Plugins catalog',
      },
    })
  }
  expect((await app.request(`${base}/services`, auth)).status).toBe(200)
  expect(request).toHaveBeenCalledTimes(3)
})

test('connecting is advertised only with an https public address; a catalog-only server omits it', async () => {
  const original = config.agent.publicBackendUrl
  const { app } = setup()

  try {
    config.agent.publicBackendUrl = 'https://api.example.test'
    expect(await (await app.request(`${base}/capabilities`, auth)).json()).toEqual({
      composioCatalog: true,
      composioConnections: true,
      composioBotAccess: 1,
    })
    config.agent.publicBackendUrl = 'http://api.example.test'
    expect(await (await app.request(`${base}/capabilities`, auth)).json()).toEqual({
      composioCatalog: true,
    })
  } finally {
    config.agent.publicBackendUrl = original
  }
})

test('team connections are advertised only with their switch and connections, so an older server keeps apps off them', async () => {
  const original = config.agent.publicBackendUrl
  const flags = { mexericaComposioCatalog: true, composio: { apiKey: 'fixture-configured' } }
  const team = async (extra: object) =>
    (
      (await (
        await setup(undefined, { ...flags, ...extra }).app.request(`${base}/capabilities`, auth)
      ).json()) as Record<string, unknown>
    ).composioTeamConnections

  try {
    config.agent.publicBackendUrl = 'https://api.example.test'
    expect(await team({ mexericaComposioTeam: true })).toBe(1)
    expect(await team({ mexericaComposioTeam: false })).toBeUndefined()
    expect(await team({})).toBeUndefined()
    config.agent.publicBackendUrl = 'http://api.example.test'
    expect(await team({ mexericaComposioTeam: true })).toBeUndefined()
  } finally {
    config.agent.publicBackendUrl = original
  }
})

test('team ownership and team reconnection are advertised with team connections only, so an older server keeps apps on the earlier behaviour', async () => {
  const original = config.agent.publicBackendUrl
  const flags = { mexericaComposioCatalog: true, composio: { apiKey: 'fixture-configured' } }
  const advertised = async (extra: object) => {
    const body = (await (
      await setup(undefined, { ...flags, ...extra }).app.request(`${base}/capabilities`, auth)
    ).json()) as Record<string, unknown>

    return [body.composioTeamOwnership, body.composioTeamReconnect]
  }

  try {
    config.agent.publicBackendUrl = 'https://api.example.test'
    expect(await advertised({ mexericaComposioTeam: true })).toEqual([1, 1])
    expect(await advertised({ mexericaComposioTeam: false })).toEqual([undefined, undefined])
    expect(await advertised({})).toEqual([undefined, undefined])
    config.agent.publicBackendUrl = 'http://api.example.test'
    expect(await advertised({ mexericaComposioTeam: true })).toEqual([undefined, undefined])
  } finally {
    config.agent.publicBackendUrl = original
  }
})

test('share requests are advertised only with team connections and names, so an older server keeps apps off them', async () => {
  const original = config.agent.publicBackendUrl
  const flags = {
    mexericaComposioCatalog: true,
    mexericaConnectionNames: true,
    composio: { apiKey: 'fixture-configured' },
  }
  const shares = async (extra: object) =>
    (
      (await (
        await setup(undefined, { ...flags, ...extra }).app.request(`${base}/capabilities`, auth)
      ).json()) as Record<string, unknown>
    ).composioShareRequests

  try {
    config.agent.publicBackendUrl = 'https://api.example.test'
    expect(await shares({ mexericaComposioTeam: true })).toBe(1)
    expect(await shares({ mexericaComposioTeam: false })).toBeUndefined()
    expect(
      await shares({ mexericaComposioTeam: true, mexericaConnectionNames: false }),
    ).toBeUndefined()
    config.agent.publicBackendUrl = 'http://api.example.test'
    expect(await shares({ mexericaComposioTeam: true })).toBeUndefined()
  } finally {
    config.agent.publicBackendUrl = original
  }
})

test('connecting from the chat is advertised only with its flag and connections, so an older server keeps apps on the old card', async () => {
  const original = config.agent.publicBackendUrl
  const flags = {
    mexericaComposioCatalog: true,
    mexericaChatConnect: true,
    composio: { apiKey: 'fixture-configured' },
  }

  try {
    config.agent.publicBackendUrl = 'https://api.example.test'
    const on = setup(undefined, flags).app
    const off = setup(undefined, { ...flags, mexericaChatConnect: false }).app

    expect(await (await on.request(`${base}/capabilities`, auth)).json()).toEqual({
      composioCatalog: true,
      composioConnections: true,
      composioBotAccess: 1,
      chatConnect: 3,
    })
    expect(await (await off.request(`${base}/capabilities`, auth)).json()).not.toHaveProperty(
      'chatConnect',
    )
    config.agent.publicBackendUrl = 'http://api.example.test'
    expect(await (await on.request(`${base}/capabilities`, auth)).json()).toEqual({
      composioCatalog: true,
    })
  } finally {
    config.agent.publicBackendUrl = original
  }
})

test.each([
  [false, 'personal_key', 'personal_key', 'personal_key'],
  [true, 'personal_key', 'personal_key', 'needs_setup'],
])(
  'with generic keys %p only a service that offers an API key stays connectable',
  async (enabled, apiKey, both, bearerOnly) => {
    const request = mock((_method: string, _path: string) =>
      Promise.resolve({
        ...headers,
        items: [
          toolkit('key-only', { auth_schemes: ['API_KEY'], composio_managed_auth_schemes: [] }),
          toolkit('key-and-token', {
            auth_schemes: ['bearer_token', 'api_key'],
            composio_managed_auth_schemes: [],
          }),
          toolkit('token-only', {
            auth_schemes: ['BEARER_TOKEN'],
            composio_managed_auth_schemes: [],
          }),
          toolkit('sentry', {
            auth_schemes: ['BEARER_TOKEN'],
            composio_managed_auth_schemes: [],
          }),
        ],
        next_cursor: null,
      }),
    )
    const page = await createComposioCatalog(request, { genericKeys: () => enabled }).listServices(
      {},
    )

    expect(page.items.map(({ slug, authState }) => [slug, authState])).toEqual([
      ['key-only', apiKey],
      ['key-and-token', both],
      ['token-only', bearerOnly],
      ['sentry', 'personal_key'],
    ])
    expect(page.items[0]).not.toHaveProperty('schemes')
  },
)

const google = ['gmail', 'googledrive', 'googlecalendar']

test('a Google service joins the catalog only while its own switch is on (MEP-99)', async () => {
  const request = mock((_method: string, path: string): Promise<unknown> =>
    Promise.resolve(
      path.startsWith('/tools')
        ? {
            ...headers,
            items: [
              tool('GMAIL_MOVE_TO_TRASH', 'gmail'),
              tool('GMAIL_DELETE_MESSAGE', 'gmail'),
              tool('GMAIL_DELETE_THREAD', 'gmail'),
              tool('GMAIL_BATCH_DELETE_MESSAGES', 'gmail'),
            ],
          }
        : { ...headers, items: [...legacy.map((slug) => toolkit(slug)), toolkit('notion')] },
    ),
  )
  const listed = async (migrated: string[]) => {
    const app = new Hono()

    app.route(
      base,
      createComposioCatalogRoutes(
        { mexericaComposioCatalog: true, composio: { apiKey: 'fixture-configured' } },
        createComposioCatalog(request, { migrated: () => migrated }),
      ),
    )
    app.onError(errorHandler)
    const services = (await (await app.request(`${base}/services`, auth)).json()) as {
      items: { slug: string }[]
    }

    return { app, slugs: services.items.map(({ slug }) => slug) }
  }

  // Off: the services stay hidden and cannot be looked up, as before.
  const off = await listed([])

  expect(off.slugs).toEqual(['notion'])
  for (const slug of google) {
    expect((await off.app.request(`${base}/services/${slug}/actions`, auth)).status).toBe(404)
  }

  const drive = await listed(['googledrive'])

  expect(drive.slugs).toEqual(['googledrive', 'notion'])

  const all = await listed(google)

  expect(all.slugs).toEqual([...google, 'notion'])
  for (const slug of ['trello', 'figma', 'supabase', 'vercel']) {
    expect(all.slugs).not.toContain(slug)
  }
  const actions = (await (
    await all.app.request(`${base}/services/gmail/actions`, auth)
  ).json()) as {
    items: { slug: string }[]
  }

  expect(actions.items.map(({ slug }) => slug)).toEqual(['GMAIL_MOVE_TO_TRASH'])
})

test('the server announces Figma as moved only with its switch and team connections on (MEP-99)', async () => {
  const original = config.agent.publicBackendUrl
  const flags = {
    mexericaComposioCatalog: true,
    mexericaComposioTeam: true,
    mexericaComposioCatalogFigma: true,
    composio: { apiKey: 'fixture-configured' },
  }
  const capabilities = async (each: Parameters<typeof createComposioCatalogRoutes>[0]) => {
    const { app } = setup(undefined, each)

    return (await (await app.request(`${base}/capabilities`, auth)).json()) as Record<
      string,
      unknown
    >
  }

  try {
    config.agent.publicBackendUrl = 'https://api.example.test'
    expect((await capabilities(flags)).composioCatalogMigrated).toEqual(['figma'])
    // Off, or without team connections: an app keeps the older Figma screen and route.
    expect(
      await capabilities({ ...flags, mexericaComposioCatalogFigma: false }),
    ).not.toHaveProperty('composioCatalogMigrated')
    expect(await capabilities({ ...flags, mexericaComposioTeam: false })).not.toHaveProperty(
      'composioCatalogMigrated',
    )
  } finally {
    config.agent.publicBackendUrl = original
  }
})

test('the server announces Trello as moved only with its own switch and team connections on (MEP-99)', async () => {
  const original = config.agent.publicBackendUrl
  const flags = {
    mexericaComposioCatalog: true,
    mexericaComposioTeam: true,
    mexericaComposioCatalogTrello: true,
    composio: { apiKey: 'fixture-configured' },
  }
  const capabilities = async (each: Parameters<typeof createComposioCatalogRoutes>[0]) => {
    const { app } = setup(undefined, each)

    return (await (await app.request(`${base}/capabilities`, auth)).json()) as Record<
      string,
      unknown
    >
  }

  try {
    config.agent.publicBackendUrl = 'https://api.example.test'
    expect((await capabilities(flags)).composioCatalogMigrated).toEqual(['trello'])
    expect(
      (await capabilities({ ...flags, mexericaComposioCatalogFigma: true }))
        .composioCatalogMigrated,
    ).toEqual(['figma', 'trello'])
    // Off, or without team connections: an app keeps the older Trello screen and route.
    expect(
      await capabilities({ ...flags, mexericaComposioCatalogTrello: false }),
    ).not.toHaveProperty('composioCatalogMigrated')
    expect(await capabilities({ ...flags, mexericaComposioTeam: false })).not.toHaveProperty(
      'composioCatalogMigrated',
    )
  } finally {
    config.agent.publicBackendUrl = original
  }
})

test('the server announces the moved Google services only with their switch and connections on', async () => {
  const original = config.agent.publicBackendUrl
  const flags = {
    mexericaComposioCatalog: true,
    mexericaComposioCatalogGoogledrive: true,
    mexericaComposioCatalogGmail: false,
    mexericaComposioCatalogGooglecalendar: true,
    composio: { apiKey: 'fixture-configured' },
  }
  const capabilities = async (each: Parameters<typeof createComposioCatalogRoutes>[0]) => {
    const { app } = setup(undefined, each)

    return (await (await app.request(`${base}/capabilities`, auth)).json()) as Record<
      string,
      unknown
    >
  }

  try {
    config.agent.publicBackendUrl = 'https://api.example.test'
    expect((await capabilities(flags)).composioCatalogMigrated).toEqual([
      'googledrive',
      'googlecalendar',
    ])
    // An older server, or this one with the switches off, says nothing: the app keeps its older screens.
    expect(
      await capabilities({
        ...flags,
        mexericaComposioCatalogGoogledrive: false,
        mexericaComposioCatalogGooglecalendar: false,
      }),
    ).not.toHaveProperty('composioCatalogMigrated')
    expect(await capabilities({ ...flags, mexericaComposioCatalog: false })).toEqual({})
    config.agent.publicBackendUrl = 'http://api.example.test'
    expect(await capabilities(flags)).not.toHaveProperty('composioCatalogMigrated')
  } finally {
    config.agent.publicBackendUrl = original
  }
})

test('the whole catalog comes from the stored copy: opening never reads the provider', async () => {
  const request = mock((_method: string, path: string) =>
    Promise.resolve(
      path.includes('cursor=')
        ? { ...headers, items: [toolkit('second')], next_cursor: null }
        : { ...headers, items: [toolkit('first')], next_cursor: 'cGFnZToy' },
    ),
  )
  const store = memoryCatalogStore()
  const started: Promise<boolean>[] = []
  const refresh = createCatalogRefresh({ request, store, wait: () => Promise.resolve() })
  const listIndex = createCatalogIndex(request, {
    store,
    refresh: () => {
      const run = refresh()

      started.push(run)

      return run
    },
  })
  const nativeReads = () =>
    request.mock.calls.map(([, path]) => path).filter((path) => path.includes('type=native'))

  // No copy yet: the answer says the catalog is warming and the first refresh starts behind it.
  await expect(listIndex()).rejects.toMatchObject({ status: 503, code: 'composio_catalog_warming' })
  expect(started).toHaveLength(1)
  await started[0]
  expect(nativeReads()).toEqual([
    '/toolkits?type=native&limit=250',
    '/toolkits?type=native&limit=250&cursor=cGFnZToy',
  ])

  const reads = nativeReads().length

  expect((await listIndex()).items.map(({ slug }) => slug)).toEqual(['first', 'second'])
  expect((await listIndex()).items[0]).toMatchObject({ description: 'Example integration' })
  expect(nativeReads()).toHaveLength(reads)
  expect(started).toHaveLength(1)
})

test('a stored copy of any age is served as is, and a failed refresh keeps it', async () => {
  let clock = 0
  let fail = false
  const request = mock(() =>
    fail
      ? Promise.reject(new Error('offline'))
      : Promise.resolve({ ...headers, items: [toolkit('notion')], next_cursor: null }),
  )
  const store = memoryCatalogStore()
  const refresh = createCatalogRefresh({ request, store, wait: () => Promise.resolve() })
  const listIndex = createCatalogIndex(request, { store, refresh, now: () => clock })

  await refresh()
  clock = 30 * 24 * 60 * 60 * 1000
  fail = true
  await expect(refresh()).rejects.toThrow('offline')
  expect((await listIndex()).items.map(({ slug }) => slug)).toEqual(['notion'])
})

test('the index is announced by default and served on ?all=1; turned off, the route pages as before', async () => {
  const request = mock((_method: string, path: string) =>
    Promise.resolve({
      ...headers,
      items: [toolkit('notion')],
      next_cursor: path.includes('limit=250') ? null : 'cGFnZToy',
    }),
  )
  const on = setup(request, {
    mexericaComposioCatalog: true,
    mexericaComposioCatalogIndex: true,
    composio: { apiKey: 'fixture-configured' },
  })

  await on.warm()
  expect(await (await on.app.request(`${base}/capabilities`, auth)).json()).toMatchObject({
    composioCatalogIndex: 1,
  })
  expect(await (await on.app.request(`${base}/services?all=1`, auth)).json()).toMatchObject({
    items: [{ slug: 'notion', description: 'Example integration' }],
    nextCursor: null,
  })

  const off = setup(request)

  expect(await (await off.app.request(`${base}/capabilities`, auth)).json()).not.toHaveProperty(
    'composioCatalogIndex',
  )
  expect(await (await off.app.request(`${base}/services?all=1`, auth)).json()).toMatchObject({
    nextCursor: 'cGFnZToy',
  })
})

test('with the index on, counts and category pages come from it; turned off, both are 404', async () => {
  const request = mock(() =>
    Promise.resolve({
      ...headers,
      items: [toolkit('notion'), toolkit('vimeo')],
      next_cursor: null,
    }),
  )
  const on = setup(request, {
    mexericaComposioCatalog: true,
    mexericaComposioCatalogIndex: true,
    composio: { apiKey: 'fixture-configured' },
  })

  await on.warm()
  expect(await (await on.app.request(`${base}/capabilities`, auth)).json()).toMatchObject({
    composioCatalogPages: 1,
    composioCatalogPreview: 1,
  })
  expect(
    await (await on.app.request(`${base}/counts?order=document&hide=vimeo`, auth)).json(),
  ).toEqual({ total: 1, categories: { more: 1 } })
  expect(
    await (await on.app.request(`${base}/pages?category=more&q=not`, auth)).json(),
  ).toMatchObject({ items: [{ slug: 'notion' }], nextCursor: null })
  expect(
    await (await on.app.request(`${base}/pages?order=document&per=1`, auth)).json(),
  ).toMatchObject({ items: [{ slug: 'notion' }], nextCursor: null })
  expect((await on.app.request(`${base}/pages?cursor=x`, auth)).status).toBe(400)
  expect((await on.app.request(`${base}/pages?per=99`, auth)).status).toBe(400)

  const off = setup(request)

  expect(await (await off.app.request(`${base}/capabilities`, auth)).json()).not.toHaveProperty(
    'composioCatalogPages',
  )
  expect(await (await off.app.request(`${base}/capabilities`, auth)).json()).not.toHaveProperty(
    'composioCatalogPreview',
  )
  expect((await off.app.request(`${base}/counts`, auth)).status).toBe(404)
  expect((await off.app.request(`${base}/pages`, auth)).status).toBe(404)
})

test('the project own toolkits are advertised only with their switch and connections', async () => {
  const original = config.agent.publicBackendUrl
  const flags = {
    mexericaComposioCatalog: true,
    mexericaComposioCustomToolkits: true,
    composio: { apiKey: 'fixture-configured' },
  }

  try {
    config.agent.publicBackendUrl = 'https://api.example.test'
    const on = setup(undefined, flags).app
    const off = setup(undefined, { ...flags, mexericaComposioCustomToolkits: false }).app

    expect(await (await on.request(`${base}/capabilities`, auth)).json()).toMatchObject({
      composioCustomToolkits: 1,
    })
    expect(await (await off.request(`${base}/capabilities`, auth)).json()).not.toHaveProperty(
      'composioCustomToolkits',
    )
    config.agent.publicBackendUrl = 'http://api.example.test'
    expect(await (await on.request(`${base}/capabilities`, auth)).json()).not.toHaveProperty(
      'composioCustomToolkits',
    )
  } finally {
    config.agent.publicBackendUrl = original
  }
})
