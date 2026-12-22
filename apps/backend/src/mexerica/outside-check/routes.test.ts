import { beforeEach, describe, expect, test } from 'bun:test'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'
import { requireAuth } from '@/middleware/auth'

import { createOutsideCheckRoutes } from './routes'
import { fakeCheck, OWNER } from './test-doubles'

import type { StoredVoiceKey } from '@/mexerica/voice/keys'
import type { OutsideCheckRouteDeps } from './routes'

const tokens: Record<string, object> = {
  app: { user: { id: OWNER }, sessionId: 'app' },
  bot: { user: { id: OWNER }, cliToken: { kind: 'personal', botSessionId: 'bot-1' } },
}

useIdentity({ authenticateToken: (token) => Promise.resolve((tokens[token] ?? null) as never) })

const KEY = 'fixture-key-of-the-person-1234'
let world: ReturnType<typeof fakeCheck>
let deps: OutsideCheckRouteDeps
let answer = 200
let offered = true
let deleting = false

beforeEach(() => {
  world = fakeCheck({ enabled: false, google: null, openai: null })
  answer = 200
  offered = true
  deleting = false
  deps = {
    settings: () => ({ enabled: offered, readsPerDay: 2000, doubtsPerDay: 200 }),
    choices: world.store,
    keys: {
      ...world.keyStore,
      list: () => Promise.resolve([...world.keys.values()]),
      put(entry) {
        world.keys.set(entry.provider, entry)

        return Promise.resolve()
      },
      mark(_userId, provider, _revision, status) {
        world.keys.set(provider, { ...(world.keys.get(provider) as StoredVoiceKey), status })

        return Promise.resolve(true)
      },
      remove: (_userId, provider) => Promise.resolve(world.keys.delete(provider)),
    },
    sealer: {
      seal: (text) => ({ ciphertext: text }) as never,
      open: (envelope) => envelope.ciphertext,
    },
    upstream: () => Promise.resolve(new Response('{}', { status: answer })),
    deletionPending: () => Promise.resolve(deleting),
    removeAll() {
      world.keys.clear()

      return Promise.resolve()
    },
    now: () => new Date('2026-12-22T12:00:00Z'),
  }
})

async function ask(method: string, path: string, body?: unknown, token = 'app') {
  const response = await createOutsideCheckRoutes(deps, requireAuth)
    .onError(errorHandler)
    .request(path, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const text = await response.text()

  return { status: response.status, text, body: JSON.parse(text) as Record<string, unknown> }
}
const enabled = () => world.choices.get(OWNER)?.enabled

describe('the offer', () => {
  test('says the daily limit; a server that turned it off offers and keeps nothing', async () => {
    expect((await ask('GET', '/capabilities')).body).toEqual({
      outsideCheck: { readsPerDay: 2000 },
    })
    offered = false
    expect((await ask('GET', '/capabilities')).body).toEqual({})
    expect((await ask('PUT', '/', { enabled: true })).status).toBe(404)
  })

  test("a Bot's own token neither reads nor turns it on", async () => {
    for (const [method, path] of [
      ['GET', '/'],
      ['PUT', '/'],
      ['PUT', '/keys/google'],
      ['DELETE', '/keys/google'],
    ] as const)
      expect((await ask(method, path, method === 'PUT' ? {} : undefined, 'bot')).status).toBe(403)
  })
})

describe('turning it on', () => {
  test('starts off, and needs the Google key: OpenAI alone is not enough', async () => {
    expect((await ask('GET', '/')).body).toEqual({ enabled: false, keys: [] })
    expect((await ask('PUT', '/keys/openai', { key: KEY })).status).toBe(200)
    const refused = await ask('PUT', '/', { enabled: true })

    expect(refused.status).toBe(409)
    expect(refused.text).toContain('outside_check_needs_key')
    expect(enabled()).toBe(false)
  })

  test('saving a key does not turn it on, and never sends the key back', async () => {
    const saved = await ask('PUT', '/keys/google', { key: KEY })

    expect(saved.body).toMatchObject({
      enabled: false,
      keys: [{ provider: 'google', last4: '1234', status: 'ok' }],
    })
    expect(saved.text).not.toContain(KEY)
    expect((await ask('PUT', '/', { enabled: true })).body).toMatchObject({ enabled: true })
    expect((await ask('PUT', '/', { enabled: false })).body).toMatchObject({ enabled: false })
  })

  test('a key the provider refuses is not saved', async () => {
    answer = 401
    expect((await ask('PUT', '/keys/google', { key: KEY })).status).toBe(422)
    expect(world.keys.size).toBe(0)
  })
})

describe('without the Google key it is off', () => {
  beforeEach(async () => {
    await ask('PUT', '/keys/google', { key: KEY })
    await ask('PUT', '/', { enabled: true })
  })

  test('removed here', async () => {
    expect((await ask('DELETE', '/keys/google')).body).toEqual({ enabled: false, keys: [] })
    await ask('PUT', '/keys/google', { key: KEY })
    expect(enabled()).toBe(false)
  })

  test('removed in Voice', async () => {
    world.keys.clear()
    expect((await ask('GET', '/')).body).toEqual({ enabled: false, keys: [] })
    expect(enabled()).toBe(false)
  })

  test('a problem shows with the key it happened to, and goes once the key works', async () => {
    const { revision } = world.keys.get('google') as StoredVoiceKey

    await world.store.setProblem(OWNER, 'google', { kind: 'limit', revision, at: new Date() })
    expect((await ask('GET', '/')).body).toMatchObject({ keys: [{ problem: 'limit' }] })
    const tested = await ask('POST', '/keys/google/test')

    expect(tested.text).not.toContain('problem')
    expect(tested.body).toMatchObject({ enabled: true, keys: [{ status: 'ok' }] })
  })

  test('an account being deleted keeps no key', async () => {
    deleting = true
    expect((await ask('PUT', '/keys/openai', { key: KEY })).status).toBe(409)
    expect(world.keys.size).toBe(0)
  })
})
