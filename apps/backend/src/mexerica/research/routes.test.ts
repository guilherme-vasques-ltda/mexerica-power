import { beforeEach, describe, expect, test } from 'bun:test'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'
import { requireAuth } from '@/middleware/auth'

import { createResearchRoutes } from './routes'
import { answered, BOT, MAKER, researchDeps, secretOf } from './test-doubles'

import type { ResearchRouteDeps } from './routes'

const tokens: Record<string, object> = {
  app: { user: { id: MAKER }, sessionId: 'app' },
  bot: { user: { id: MAKER }, cliToken: { kind: 'personal', botSessionId: BOT.sessionId } },
}

useIdentity({ authenticateToken: (token) => Promise.resolve((tokens[token] ?? null) as never) })

let world = researchDeps()
let deps: ResearchRouteDeps
let deleting = false

beforeEach(() => {
  world = researchDeps()
  deleting = false
  world.state.answer = ({ url }) => answered({}, url.includes('exa') ? 400 : 200)
  deps = {
    settings: () => world.state.settings,
    choices: world.choices,
    keys: world.keyStore,
    sealer: world.sealer,
    http: world.deps.http,
    ownedBot: (_c, botId) => Promise.resolve(botId === BOT.sessionId ? { ...BOT, botId } : null),
    deletionPending: () => Promise.resolve(deleting),
    removeAll: () => {
      world.keys.clear()

      return Promise.resolve()
    },
    now: () => new Date('2026-12-21T12:00:00Z'),
  }
})

async function ask(method: string, path: string, body?: unknown, token = 'app') {
  const response = await createResearchRoutes(deps, requireAuth)
    .onError(errorHandler)
    .request(path, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const text = await response.text()

  return { status: response.status, text, body: JSON.parse(text) as Record<string, unknown> }
}

describe('the offer', () => {
  test('says the services and the limits', async () => {
    expect((await ask('GET', '/capabilities')).body).toEqual({
      research: { services: ['exa', 'firecrawl'], callsPerTurn: 5, callsPerDay: 8 },
    })
  })

  test('switched off, nothing is offered, but a saved key can still be removed', async () => {
    world.state.settings = { ...world.state.settings, enabled: false }

    expect((await ask('GET', '/capabilities')).body).toEqual({})
    expect((await ask('GET', '/')).status).toBe(404)
    expect((await ask('PUT', '/active', { service: 'exa' })).status).toBe(404)
    expect((await ask('DELETE', '/keys/exa')).status).toBe(200)
    expect(world.keys.has('exa')).toBe(false)
  })

  test("a Bot's own token reaches none of it", async () => {
    for (const [method, path] of [
      ['GET', '/'],
      ['PUT', '/active'],
      ['PUT', '/keys/exa'],
      ['PUT', `/bots/${BOT.sessionId}`],
    ] as const)
      expect((await ask(method, path, method === 'GET' ? undefined : {}, 'bot')).status).toBe(403)
  })
})

describe('three separate acts', () => {
  test('saving both keys puts neither in use and lets no Bot in', async () => {
    world.keys.clear()
    for (const service of ['exa', 'firecrawl'] as const) {
      const saved = await ask('PUT', `/keys/${service}`, { key: secretOf(service) })

      expect(saved.status).toBe(200)
      expect(saved.text).not.toContain(secretOf(service))
    }
    const { body, text } = await ask('GET', '/')

    expect(body).toMatchObject({
      active: null,
      keys: [
        { provider: 'exa', last4: '6789', status: 'ok' },
        { provider: 'firecrawl', last4: '6789', status: 'ok' },
      ],
      bots: { exa: [], firecrawl: [] },
    })
    expect(text).not.toContain('ciphertext')
  })

  test('there is only ever one in use, and it lets no Bot in', async () => {
    expect((await ask('PUT', '/active', { service: 'exa' })).body).toMatchObject({ active: 'exa' })
    expect((await ask('PUT', '/active', { service: 'firecrawl' })).body).toMatchObject({
      active: 'firecrawl',
      bots: { exa: [], firecrawl: [] },
    })
    expect((await ask('PUT', '/active', { service: ['exa', 'firecrawl'] })).status).toBe(422)
    expect((await ask('PUT', '/active', { service: null })).body).toMatchObject({ active: null })
  })

  test('a service with no working key cannot be put in use', async () => {
    world.keys.delete('exa')

    expect(await ask('PUT', '/active', { service: 'exa' })).toMatchObject({
      status: 409,
      body: { error: { code: 'research_key_missing' } },
    })
  })

  test('a Bot is let into one service at a time, and only by its maker', async () => {
    expect(
      (await ask('PUT', `/bots/${BOT.sessionId}`, { services: { exa: true } })).body,
    ).toMatchObject({
      active: null,
      bots: { exa: [BOT.sessionId], firecrawl: [] },
    })
    expect((await ask('PUT', '/bots/someone-elses', { services: { exa: true } })).status).toBe(404)
  })

  test('removing the key in use leaves nothing in use, even once a key is saved again', async () => {
    await ask('PUT', '/active', { service: 'exa' })

    expect((await ask('DELETE', '/keys/exa')).body).toMatchObject({ active: null })
    expect((await ask('PUT', '/keys/exa', { key: secretOf('exa') })).body).toMatchObject({
      active: null,
    })
  })
})

describe('checking a key', () => {
  test('uses a call that spends nothing', async () => {
    await ask('POST', '/keys/exa/test')
    await ask('POST', '/keys/firecrawl/test')

    expect(world.calls).toMatchObject([
      { url: 'https://api.exa.ai/search', method: 'POST', body: '{}' },
      { url: 'https://api.firecrawl.dev/v2/team/credit-usage', method: 'GET' },
    ])
  })

  test('a key the service refuses is not saved', async () => {
    world.keys.clear()
    world.state.answer = () => answered({ error: secretOf('exa') }, 401)
    const refused = await ask('PUT', '/keys/exa', { key: secretOf('exa') })

    expect(refused).toMatchObject({
      status: 422,
      body: { error: { code: 'research_key_invalid' } },
    })
    expect(refused.text).not.toContain(secretOf('exa'))
    expect(world.keys.size).toBe(0)
  })

  test('a service that does not answer neither saves nor spoils a key', async () => {
    world.state.answer = () => answered('', 503)

    expect(await ask('POST', '/keys/exa/test')).toMatchObject({
      status: 503,
      body: { error: { code: 'research_unreachable' } },
    })
    expect(world.keys.get('exa')!.status).toBe('ok')
  })

  test('is limited per hour, and an odd key is refused before any call', async () => {
    expect((await ask('PUT', '/keys/exa', { key: 'short' })).body).toMatchObject({
      error: { code: 'research_key_malformed' },
    })
    world.checks.left = 0
    expect((await ask('POST', '/keys/exa/test')).status).toBe(429)
    expect(world.calls).toEqual([])
  })
})

test('an account being deleted keeps no key, even one saved meanwhile', async () => {
  world.state.answer = () => {
    deleting = true

    return answered({}, 400)
  }

  expect((await ask('PUT', '/keys/exa', { key: secretOf('exa') })).status).toBe(409)
  expect(world.keys.size).toBe(0)
})

test('only a signed-in owner may change or check a monitored source', async () => {
  const path = `/bots/${BOT.sessionId}/source`
  const config = {
    revision: null,
    source: { url: 'https://example.test/returns', refreshHours: 8, validHours: 24 },
  }

  deps.sources = {
    store: {
      get: async () => null,
      set: async () => true,
      claim: async () => false,
      settle: async () => undefined,
    },
    now: deps.now,
    authorize: async () => true,
    policy: () => ({ blockedDomains: [], allowedDomains: [] }),
    fetch: async () => {
      throw new Error('must not try to fetch')
    },
  }

  expect((await ask('GET', '/capabilities')).body).toMatchObject({
    research: { managedSources: true },
  })
  expect((await ask('PUT', path, config, 'bot')).status).toBe(403)
  expect((await ask('PUT', '/bots/private/source', config)).status).toBe(404)
  expect(
    (
      await ask('PUT', path, {
        ...config,
        source: { ...config.source, url: 'https://example.test/returns?secret=internal' },
      })
    ).status,
  ).toBe(422)
  expect((await ask('PUT', path, config)).status).toBe(200)
  expect((await ask('POST', `${path}/check`)).status).toBe(404)
  expect(world.calls).toHaveLength(0)
})
