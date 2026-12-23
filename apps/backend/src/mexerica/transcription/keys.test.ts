import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { createMexericaVoiceRoutes } from '@/mexerica/voice/routes'
import { memoryDeps } from '@/mexerica/voice/test-doubles'
import { requireAuth } from '@/middleware/auth'

import { createTranscriptionRoutes } from './routes'

import type { TranscriptionKeyDeps } from './routes'
import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'
import type { Upstream } from '@/mexerica/voice/keys'

useReservedBoundary(noReservedBots)

const person = () => ({ id: new ObjectId().toHexString() })
const owner = person()
const tokens: Record<string, object> = {
  'fixture-session': { user: owner, sessionId: 'fixture-app' },
  'fixture-cli-personal': {
    user: owner,
    sessionId: 'fixture-app',
    cliToken: { id: 't1', kind: 'personal' },
  },
  'fixture-cli-agent': {
    user: owner,
    sessionId: 'fixture-app',
    cliToken: { id: 't2', kind: 'agent' },
  },
  'fixture-agent-run': { user: owner, sessionId: 'fixture-app', agentRun: true },
}

useIdentity({
  authenticateToken: (token) => Promise.resolve((tokens[token] ?? null) as never),
})

const off: MexericaTranscriptionSettings = {
  enabled: false,
  managedKey: undefined,
  freeMinutes: 0,
  overageUsdPerHour: null,
  maxFileMinutes: 60,
  maxFileBytes: 1024,
  alertMinutes: null,
  apiUrl: 'https://transcription.test',
  uploadHosts: [],
}
const on = { ...off, enabled: true }
const KEY = 'mamute-0123456789abcdefWXYZ'

function setup(settings = on, upstreamStatus = 200) {
  const seen: { url: string; authorization: string | null }[] = []
  const upstream: Upstream = (url, init) => {
    seen.push({ url, authorization: new Headers(init.headers).get('Authorization') })

    return Promise.resolve(new Response('{"data":{}}', { status: upstreamStatus }))
  }
  const deps = memoryDeps({ upstream })
  let current = settings
  const app = new Hono()
    .use('*', requireAuth)
    .route(
      '/agent',
      createTranscriptionRoutes(() => current, deps),
    )
    .onError(errorHandler)
  const call = async (method: string, path: string, body?: unknown, token = 'fixture-session') => {
    const response = await app.request(`/agent/mexerica-transcription${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const text = await response.text()

    return {
      status: response.status,
      body: text ? (JSON.parse(text) as Record<string, unknown>) : null,
      response,
    }
  }

  return {
    call,
    deps,
    seen,
    set: (next: MexericaTranscriptionSettings) => {
      current = next
    },
  }
}

describe("a person's own transcription key", () => {
  test('the offer says this server keeps a personal key', async () => {
    const { call } = setup()

    expect((await call('GET', '/capabilities')).body).toMatchObject({
      transcription: { personalKey: true },
    })
  })

  test('saved sealed after the provider accepts it; the apps see only the last four', async () => {
    const { call, deps, seen } = setup()
    const saved = await call('PUT', '/keys/mamute', { key: `  ${KEY}  ` })

    expect(saved.status).toBe(200)
    expect(saved.response.headers.get('Cache-Control')).toBe('no-store')
    expect(saved.body).toEqual({
      key: { provider: 'mamute', last4: 'WXYZ', status: 'ok', checkedAt: expect.any(String) },
    })
    expect(JSON.stringify(saved.body)).not.toContain(KEY)
    expect(seen).toEqual([
      { url: 'https://transcription.test/v1/transcripts/balance', authorization: KEY },
    ])
    const stored = deps.keys.get(`${owner.id}:mamute`)

    expect(stored?.secret.ciphertext).toBe(Buffer.from(KEY).toString('base64'))
    expect((await call('GET', '/keys')).body).toEqual({ keys: [saved.body?.key] })
  })

  test("saving or removing the key has the owner's bots send their media choice again", async () => {
    const { call, deps } = setup()
    const changed: string[] = []

    ;(deps as TranscriptionKeyDeps).keyChanged = (userId) => {
      changed.push(userId)

      return Promise.resolve()
    }
    expect((await call('PUT', '/keys/mamute', { key: KEY })).status).toBe(200)
    expect((await call('DELETE', '/keys/mamute')).status).toBe(204)
    expect(changed).toEqual([owner.id, owner.id])
  })

  test('a key the provider refuses is never stored', async () => {
    const { call, deps } = setup(on, 401)
    const refused = await call('PUT', '/keys/mamute', { key: KEY })

    expect(refused.status).toBe(422)
    expect(refused.body).toMatchObject({ error: { code: 'transcription_key_invalid' } })
    expect(deps.keys.size).toBe(0)
  })

  test('a malformed key never reaches the provider', async () => {
    const { call, seen } = setup()

    expect((await call('PUT', '/keys/mamute', { key: 'short' })).status).toBe(422)
    expect((await call('PUT', '/keys/mamute', { key: `${KEY} with space` })).status).toBe(422)
    expect(seen).toEqual([])
  })

  test('a provider that cannot be reached is an error, not an invalid key', async () => {
    const { call, deps } = setup(on, 500)

    const failed = await call('PUT', '/keys/mamute', { key: KEY })

    expect(failed.status).toBeGreaterThanOrEqual(500)
    expect(failed.body).toMatchObject({ error: { code: 'transcription_provider_unreachable' } })
    expect(deps.keys.size).toBe(0)
  })

  test('checking again marks the saved key', async () => {
    const { call, deps } = setup()

    await call('PUT', '/keys/mamute', { key: KEY })
    deps.upstream = () => Promise.resolve(new Response('', { status: 401 }))
    const checked = await call('POST', '/keys/mamute/test')

    expect(checked.body).toMatchObject({ key: { status: 'invalid' } })
  })

  test('with transcription off the key cannot be saved but can still be seen and removed', async () => {
    const { call, set } = setup()

    await call('PUT', '/keys/mamute', { key: KEY })
    set(off)
    expect((await call('PUT', '/keys/mamute', { key: KEY })).status).toBe(404)
    expect((await call('POST', '/keys/mamute/test')).status).toBe(404)
    expect((await call('GET', '/keys')).body?.keys).toHaveLength(1)
    expect((await call('DELETE', '/keys/mamute')).status).toBe(204)
    expect((await call('GET', '/keys')).body).toEqual({ keys: [] })
  })

  test('only the person: a bot, an agent token or a task run is refused', async () => {
    const { call } = setup()

    for (const token of ['fixture-cli-agent', 'fixture-agent-run']) {
      expect((await call('PUT', '/keys/mamute', { key: KEY }, token)).status).toBe(403)
      expect((await call('GET', '/keys', undefined, token)).status).toBe(403)
      expect((await call('DELETE', '/keys/mamute', undefined, token)).status).toBe(403)
    }
    expect((await call('GET', '/keys', undefined, 'fixture-cli-personal')).status).toBe(200)
  })

  test('a deletion that lands while the provider checks the key leaves no key behind', async () => {
    const { call, deps } = setup()
    let requested = false
    let removed = false

    deps.upstream = () => {
      requested = true

      return Promise.resolve(new Response('{}', { status: 200 }))
    }
    deps.deletionPending = () => Promise.resolve(requested)
    deps.removeAll = () => {
      removed = true
      deps.keys.clear()

      return Promise.resolve()
    }
    expect((await call('PUT', '/keys/mamute', { key: KEY })).status).toBe(409)
    expect(removed).toBe(true)
    expect(deps.keys.size).toBe(0)
  })

  test('an account being deleted keeps no key', async () => {
    const { call, deps } = setup()
    let removed = false

    deps.deletionPending = () => Promise.resolve(true)
    deps.removeAll = () => {
      removed = true

      return Promise.resolve()
    }
    expect((await call('PUT', '/keys/mamute', { key: KEY })).status).toBe(409)
    expect(removed).toBe(true)
  })

  test('a save cut short after staging leaves only an unreadable key that expires', async () => {
    const { call, deps } = setup()

    deps.deletionPending = (() => {
      let calls = 0

      return () => (++calls > 1 ? Promise.reject(new Error('down')) : Promise.resolve(false))
    })()
    expect((await call('PUT', '/keys/mamute', { key: KEY })).status).toBe(500)
    expect(deps.keys.size).toBe(0)
    expect(deps.staged.size).toBe(1)
    deps.deletionPending = () => Promise.resolve(false)
    const listed = await call('GET', '/keys')

    expect(listed.status).toBe(200)
    expect(listed.body).toEqual({ keys: [] })
  })

  test('a replacement cut short before its confirmation keeps the previous key', async () => {
    const { call, deps } = setup()

    expect((await call('PUT', '/keys/mamute', { key: KEY })).status).toBe(200)
    deps.deletionPending = (() => {
      let calls = 0

      return () => (++calls > 1 ? Promise.reject(new Error('down')) : Promise.resolve(false))
    })()
    expect((await call('PUT', '/keys/mamute', { key: `${KEY.slice(0, -4)}NEW1` })).status).toBe(500)
    deps.deletionPending = () => Promise.resolve(false)
    const listed = await call('GET', '/keys')

    expect(listed.body).toMatchObject({ keys: [{ last4: KEY.slice(-4) }] })
  })

  test('a key removed before its confirmation is not saved', async () => {
    const { call, deps } = setup()
    let calls = 0

    deps.deletionPending = () => {
      if (++calls > 1) deps.staged.clear()

      return Promise.resolve(false)
    }
    expect((await call('PUT', '/keys/mamute', { key: KEY })).status).toBe(409)
    expect(deps.keys.size).toBe(0)
  })
})

test('the voice key list never shows the transcription key, and voice routes cannot touch it', async () => {
  const deps = memoryDeps()
  const now = new Date()

  await deps.store.put({
    userId: owner.id,
    provider: 'mamute',
    secret: deps.sealer.seal(KEY),
    revision: 'r1',
    last4: 'WXYZ',
    status: 'ok',
    checkedAt: now,
    updatedAt: now,
  })
  const voice = createMexericaVoiceRoutes(
    {
      enabled: true,
      realtime: false,
      tts: false,
      stt: false,
      maxCallSeconds: 1,
      silenceSeconds: 1,
      silenceMaxSeconds: 300,
      maxCalls: 20,
      maxCallsPerPerson: 1,
    },
    deps,
  ).onError(errorHandler)
  const headers = { Authorization: 'Bearer fixture-session' }

  expect(await (await voice.request('/keys', { headers })).json()).toEqual({ keys: [] })
  expect((await voice.request('/keys/mamute', { method: 'DELETE', headers })).status).toBe(404)
  expect(deps.keys.size).toBe(1)
})

test('a person sees their managed minutes only where the operator offers them', async () => {
  const { call, deps, set } = setup()
  const asked: string[] = []
  const month = (usedMinutes: number) => (userId: string) => {
    asked.push(userId)

    return Promise.resolve({ month: '2026-12', usedMinutes, reservedMinutes: 1, limitMinutes: 120 })
  }

  Object.assign(deps, { monthUsage: month(30) })
  expect((await call('GET', '/usage')).body).toEqual({})
  set({ ...on, managedKey: 'operator-key' })
  expect((await call('GET', '/usage')).body).toEqual({
    usage: { month: '2026-12', usedMinutes: 30, reservedMinutes: 1, limitMinutes: 120 },
  })
  Object.assign(deps, { monthUsage: month(119) })
  expect((await call('GET', '/usage')).body).toMatchObject({
    usage: { code: 'transcription_quota_exceeded' },
  })
  expect((await call('GET', '/usage', undefined, 'fixture-agent-run')).status).toBe(403)
  expect(asked).toEqual([owner.id, owner.id])
})
