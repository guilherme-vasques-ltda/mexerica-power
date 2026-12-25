import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { useIdentity } from '@/lib/test/doubles/identity'

import { createComposioCatalogRoutes } from './composio-catalog-routes'
import { genericKeyAuthConfigBody, genericKeyToolkit } from './composio-generic-keys'

const user = new ObjectId().toHexString()

useIdentity({
  authenticateToken: (token) =>
    Promise.resolve(
      token === 'fixture-session' ? { user: { id: user }, sessionId: 'fixture-browser' } : null,
    ),
})

const headers = { Authorization: 'Bearer fixture-session' }
const base = { mexericaComposioCatalog: true, composio: { apiKey: 'fixture' } }
const services = {
  items: [
    {
      slug: 'notion',
      name: 'Notion',
      description: '',
      logoUrl: null,
      authState: 'composio_managed',
    },
    { slug: 'tavily', name: 'Tavily', description: '', logoUrl: null, authState: 'personal_key' },
    { slug: 'zoho', name: 'Zoho', description: '', logoUrl: null, authState: 'needs_setup' },
    { slug: 'acme', name: 'Acme', description: '', logoUrl: null, authState: 'needs_setup' },
  ],
  nextCursor: null,
}
const catalog = {
  listServices: () => Promise.resolve(services),
  listActions: () => Promise.resolve({ items: [], nextCursor: null }),
  findService: () => Promise.reject(new Error('unused')),
} as never

async function withBackend<T>(body: () => Promise<T>) {
  const previous = config.agent.publicBackendUrl

  try {
    config.agent.publicBackendUrl = 'https://api.example.test'

    return await body()
  } finally {
    Object.assign(config.agent, { publicBackendUrl: previous })
  }
}

test('the auth config body for a key service is written in one place, with no credentials', () => {
  expect(genericKeyAuthConfigBody('tavily')).toEqual({
    toolkit: { slug: 'tavily' },
    auth_config: {
      type: 'use_custom_auth',
      authScheme: 'API_KEY',
      name: 'Mexerica Plugins key · tavily',
      credentials: {},
    },
  })
  expect(JSON.stringify(genericKeyAuthConfigBody('tavily'))).not.toMatch(/composio/iu)
})

test('services with a restricted dispatch of their own never take the generic key flow', () => {
  for (const slug of ['posthog', 'brave_search', 'sentry', 'sentry_mcp', 'posthog_mcp']) {
    expect(genericKeyToolkit(slug)).toBe(false)
  }
  expect(genericKeyToolkit('tavily')).toBe(true)
})

test('the capability is absent by default and appears only with the flag and working connections', async () => {
  await withBackend(async () => {
    const read = async (flags: object) =>
      (
        await createComposioCatalogRoutes({ ...base, ...flags }).request('/capabilities', {
          headers,
        })
      ).json()

    expect(await read({})).toEqual({
      composioCatalog: true,
      composioConnections: true,
      composioBotAccess: 1,
    })
    expect(await read({ mexericaComposioGenericKeys: false })).toEqual({
      composioCatalog: true,
      composioConnections: true,
      composioBotAccess: 1,
    })
    expect(await read({ mexericaComposioGenericKeys: true })).toEqual({
      composioCatalog: true,
      composioConnections: true,
      composioBotAccess: 1,
      composioGenericKeys: true,
    })
    expect(
      await read({ mexericaComposioGenericKeys: true, mexericaComposioCatalog: false }),
    ).toEqual({})
  })
  const previous = config.agent.publicBackendUrl

  try {
    config.agent.publicBackendUrl = ''
    const response = await createComposioCatalogRoutes({
      ...base,
      mexericaComposioGenericKeys: true,
    }).request('/capabilities', { headers })

    expect(await response.json()).toEqual({ composioCatalog: true })
  } finally {
    Object.assign(config.agent, { publicBackendUrl: previous })
  }
})

test('the service list is untouched without the flag and marks only own pending requests with it', async () => {
  await withBackend(async () => {
    const asked: string[][] = []
    const teams: string[] = []
    const requested = (_user: string, teamId: string, slugs: string[]) => {
      teams.push(teamId)
      asked.push(slugs)

      return Promise.resolve(new Set(['zoho']))
    }
    const teamId = 'a'.repeat(24)
    const get = async (flags: object, search = `?team=${teamId}`) =>
      createComposioCatalogRoutes({ ...base, ...flags }, catalog, requested).request(
        `/services${search}`,
        { headers },
      )

    expect(await (await get({})).json()).toEqual(services)
    expect(asked).toEqual([])
    const body = (await (await get({ mexericaComposioGenericKeys: true })).json()) as {
      items: { slug: string; setupRequested?: boolean }[]
    }

    expect(asked).toEqual([['zoho', 'acme']])
    expect(teams).toEqual([teamId])
    expect(body.items.map(({ slug, setupRequested }) => [slug, setupRequested])).toEqual([
      ['notion', undefined],
      ['tavily', undefined],
      ['zoho', true],
      ['acme', undefined],
    ])
    expect(JSON.stringify(services)).not.toContain('setupRequested')
    asked.length = 0
    const noTeam = await get({ mexericaComposioGenericKeys: true }, '')

    expect(JSON.stringify(await noTeam.json())).not.toContain('setupRequested')
    const badTeam = await get({ mexericaComposioGenericKeys: true }, '?team=not-a-team')

    expect(badTeam.status).toBe(200)
    expect(JSON.stringify(await badTeam.json())).not.toContain('setupRequested')
    expect(asked).toEqual([])
  })
})
