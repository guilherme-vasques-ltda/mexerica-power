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

test('personal key capability is additive, omits config IDs and stays absent by default', async () => {
  const previous = config.agent.publicBackendUrl
  const flags = { mexericaComposioCatalog: true, composio: { apiKey: 'fixture' } }
  const read = async (app = createComposioCatalogRoutes(flags)) =>
    (
      await app.request('/capabilities', { headers: { Authorization: 'Bearer fixture-session' } })
    ).json()

  try {
    config.agent.publicBackendUrl = 'https://api.example.test'
    expect(await read()).toEqual({ composioCatalog: true, composioConnections: true })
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
