import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { useIdentity } from '@/lib/test/doubles/identity'

import { createComposioCatalogRoutes } from './composio-catalog-routes'

useIdentity({
  authenticateToken: (token) =>
    Promise.resolve(
      token === 'fixture-session'
        ? { user: { id: new ObjectId().toHexString() }, sessionId: 'fixture-browser' }
        : null,
    ),
})

test('MCP query readiness is additive and independent of the Composio flag', async () => {
  const flags = {
    mexericaComposioCatalog: false,
    composio: {},
    mexericaMcpContext7Query: true,
    mexericaMcpFirecrawlQuery: true,
  }
  const headers = { Authorization: 'Bearer fixture-session' }
  const read = async (allowPrivateHosts: boolean) =>
    (
      await createComposioCatalogRoutes({ ...flags, outbound: { allowPrivateHosts } }).request(
        '/capabilities',
        { headers },
      )
    ).json()

  expect(await read(false)).toEqual({ mcpQueryProfiles: ['context7', 'firecrawl'] })
  expect(await read(true)).toEqual({})
})

test('the Mintlify search is announced only while its switch is on', async () => {
  const read = async (mexericaMcpMintlifySearch?: boolean) =>
    (
      await createComposioCatalogRoutes({
        mexericaComposioCatalog: false,
        composio: {},
        outbound: { allowPrivateHosts: false },
        mexericaMcpMintlifySearch,
      }).request('/capabilities', { headers: { Authorization: 'Bearer fixture-session' } })
    ).json()

  expect(await read(true)).toEqual({ mcpQueryProfiles: ['mintlify_search'] })
  expect(await read(false)).toEqual({})
  expect(await read()).toEqual({})
})

test('personal key capability is additive, omits config IDs and stays absent by default', async () => {
  const previous = config.agent.publicBackendUrl
  const flags = { mexericaComposioCatalog: true, composio: { apiKey: 'fixture' } }
  const read = async (app = createComposioCatalogRoutes(flags)) =>
    (
      await app.request('/capabilities', { headers: { Authorization: 'Bearer fixture-session' } })
    ).json()

  try {
    config.agent.publicBackendUrl = 'https://api.example.test'
    expect(await read()).toEqual({
      composioCatalog: true,
      composioConnections: true,
      composioBotAccess: 1,
    })
    expect(
      await read(
        createComposioCatalogRoutes({
          ...flags,
          mexericaComposioPersonalKeyConfigs: { posthog: 'ac_fixture', brave_search: 'invalid' },
        }),
      ),
    ).toEqual({
      composioCatalog: true,
      composioConnections: true,
      composioBotAccess: 1,
      composioHostedPersonalKey: ['posthog'],
    })
    expect(
      await read(
        createComposioCatalogRoutes({
          ...flags,
          mexericaComposioCatalog: false,
          mexericaComposioPersonalKeyConfigs: { posthog: 'ac_fixture' },
        }),
      ),
    ).toEqual({})
  } finally {
    Object.assign(config.agent, { publicBackendUrl: previous })
  }
})

test('Brave discovery requires both gates and Firecrawl never falls back to generic Composio actions', async () => {
  const previous = config.agent.publicBackendUrl
  const flags = {
    mexericaComposioCatalog: true,
    composio: { apiKey: 'fixture' },
    mexericaComposioPersonalKeyConfigs: { brave_search: 'ac_fixture' },
  }
  const headers = { Authorization: 'Bearer fixture-session' }
  const servicePath = '/services/brave_search/actions'

  try {
    config.agent.publicBackendUrl = 'https://api.example.test'
    const old = createComposioCatalogRoutes(flags)
    const enabled = createComposioCatalogRoutes({ ...flags, mexericaComposioBraveQuery: true })

    expect(await (await old.request(servicePath, { headers })).json()).toEqual({
      items: [],
      nextCursor: null,
    })
    expect(await (await enabled.request('/capabilities', { headers })).json()).toMatchObject({
      composioBraveQuery: true,
    })
    expect(await (await enabled.request(servicePath, { headers })).json()).toMatchObject({
      items: [{ slug: 'BRAVE_SEARCH_SEARCH_WEB_GET' }],
      nextCursor: null,
    })
    expect(
      await (await enabled.request('/services/firecrawl/actions', { headers })).json(),
    ).toEqual({
      items: [],
      nextCursor: null,
    })
  } finally {
    Object.assign(config.agent, { publicBackendUrl: previous })
  }
})
