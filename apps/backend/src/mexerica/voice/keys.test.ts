import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'

import { checkVoiceKey } from './keys'
import { VOICE_KEY_CHECKS_PER_HOUR, createMexericaVoiceRoutes } from './routes'
import { memoryDeps } from './test-doubles'

import type { MexericaVoiceSettings } from '@/config/mexerica-voice'

const person = new ObjectId().toHexString()
const other = new ObjectId().toHexString()
const tokens: Record<string, { user: { id: string }; sessionId?: string }> = {
  'fixture-person': { user: { id: person }, sessionId: 'fixture-app' },
  'fixture-other': { user: { id: other }, sessionId: 'fixture-app-2' },
}

useIdentity({ authenticateToken: (token) => Promise.resolve(tokens[token] ?? null) })

const on: MexericaVoiceSettings = {
  enabled: true,
  realtime: false,
  tts: false,
  stt: false,
  maxCallSeconds: 1800,
  silenceSeconds: 60,
  silenceMaxSeconds: 300,
  maxCalls: 20,
  maxCallsPerPerson: 1,
}
const KEY = 'sk-fixture-0123456789abcdefWXYZ'

function harness(status = 200, settings = on) {
  const calls: { url: string; headers: Record<string, string> }[] = []
  const deps = memoryDeps({
    upstream: (input, init) => {
      calls.push({ url: input, headers: init?.headers as Record<string, string> })

      return Promise.resolve(new Response('{"echo":"' + KEY + '"}', { status }))
    },
  })
  const app = createMexericaVoiceRoutes(settings, deps).onError(errorHandler)
  const send = async (method: string, path: string, body?: unknown, token = 'fixture-person') => {
    const response = await app.request(path, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await response.text()

    return { status: response.status, text, json: text ? (JSON.parse(text) as unknown) : null }
  }

  return { calls, deps, send }
}

test('a key is checked with its provider, sealed, and only its last four come back', async () => {
  const { calls, deps, send } = harness()
  const saved = await send('PUT', '/keys/openai', { key: `  ${KEY}  ` })

  expect(saved.status).toBe(200)
  expect(saved.json).toEqual({
    key: { provider: 'openai', last4: 'WXYZ', status: 'ok', checkedAt: '2026-12-05T12:00:00.000Z' },
  })
  expect(saved.text).not.toContain(KEY)
  expect(calls).toEqual([
    {
      url: 'https://api.openai.com/v1/models',
      headers: { Accept: 'application/json', Authorization: `Bearer ${KEY}` },
    },
  ])
  const stored = deps.keys.get(`${person}:openai`)

  expect(JSON.stringify(stored?.secret)).not.toContain(KEY)
  expect(deps.sealer.open(stored!.secret)).toBe(KEY)

  const listed = await send('GET', '/keys')

  expect(listed.json).toEqual({ keys: [saved.json && (saved.json as { key: unknown }).key] })
  expect(listed.text).not.toContain(KEY)
})

test('each provider is asked at its own address, Google by header and never in the URL', async () => {
  const { calls, send } = harness()

  await send('PUT', '/keys/google', { key: KEY })
  await send('PUT', '/keys/xai', { key: KEY })
  expect(calls.map((call) => call.url)).toEqual([
    'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1',
    'https://api.x.ai/v1/models',
  ])
  expect(calls[0]?.headers['x-goog-api-key']).toBe(KEY)
  expect(calls.every((call) => !call.url.includes(KEY))).toBe(true)
})

test('a key the provider refuses is not stored and its answer is never passed on', async () => {
  const { deps, send } = harness(401)
  const refused = await send('PUT', '/keys/openai', { key: KEY })

  expect(refused.status).toBe(422)
  expect((refused.json as { error: { code: string } }).error.code).toBe('voice_key_invalid')
  expect(refused.text).not.toContain(KEY)
  expect(deps.keys.size).toBe(0)
})

test('a provider that cannot be reached answers with a category only', async () => {
  const { send } = harness(500)
  const failed = await send('PUT', '/keys/xai', { key: KEY })

  expect(failed.status).toBe(503)
  expect((failed.json as { error: { code: string } }).error.code).toBe('voice_provider_unreachable')
  expect(failed.text).not.toContain(KEY)
})

test('what else runs on a key is told before the key goes', async () => {
  const { deps, send } = harness()
  const told: string[] = []

  deps.beforeKeyRemoval = (userId, provider) => {
    told.push(`${userId}:${provider}:${String(deps.keys.has(`${userId}:${provider}`))}`)

    return Promise.resolve()
  }
  await send('PUT', '/keys/google', { key: KEY })
  expect((await send('DELETE', '/keys/google')).status).toBe(204)
  expect(told).toEqual([`${person}:google:true`])
  expect(deps.keys.size).toBe(0)
})

test('a malformed key or an unknown provider is refused before any provider call', async () => {
  const { calls, send } = harness()

  for (const key of ['short', `${KEY} ${KEY}`, 42, undefined, 'x'.repeat(401)]) {
    expect((await send('PUT', '/keys/openai', { key })).status).toBe(422)
  }
  expect((await send('PUT', '/keys/elevenlabs', { key: KEY })).status).toBe(404)
  expect(calls).toHaveLength(0)
})

test('test re-checks the stored key and records a key that stopped working', async () => {
  const { deps, send } = harness()

  await send('PUT', '/keys/google', { key: KEY })
  deps.upstream = () => Promise.resolve(new Response('', { status: 403 }))
  const app = createMexericaVoiceRoutes(on, deps).onError(errorHandler)
  const tested = await app.request('/keys/google/test', {
    method: 'POST',
    headers: { Authorization: 'Bearer fixture-person' },
  })

  expect(await tested.json()).toMatchObject({ key: { provider: 'google', status: 'invalid' } })
  expect(deps.keys.get(`${person}:google`)?.status).toBe('invalid')
  expect((await send('POST', '/keys/xai/test')).status).toBe(404)
})

test('an OpenAI key limited to audio is kept: it signs in even if it cannot list models', async () => {
  const forbidden = () => Promise.resolve(new Response('', { status: 403 }))

  expect(await checkVoiceKey('openai', KEY, forbidden)).toBe('ok')
  expect(await checkVoiceKey('xai', KEY, forbidden)).toBe('invalid')
  expect(
    await checkVoiceKey('openai', KEY, () => Promise.resolve(new Response('', { status: 401 }))),
  ).toBe('invalid')
})

test('keys belong to one person: another person neither sees nor removes them', async () => {
  const { deps, send } = harness()

  await send('PUT', '/keys/openai', { key: KEY })
  expect((await send('GET', '/keys', undefined, 'fixture-other')).json).toEqual({ keys: [] })
  expect((await send('DELETE', '/keys/openai', undefined, 'fixture-other')).status).toBe(204)
  expect(deps.keys.size).toBe(1)
  expect((await send('DELETE', '/keys/openai')).status).toBe(204)
  expect(deps.keys.size).toBe(0)
})

test('key checks are limited per person', async () => {
  const { send } = harness()

  for (let i = 0; i < VOICE_KEY_CHECKS_PER_HOUR; i++) {
    expect((await send('PUT', '/keys/openai', { key: KEY })).status).toBe(200)
  }
  expect((await send('PUT', '/keys/openai', { key: KEY })).status).toBe(429)
  expect((await send('PUT', '/keys/openai', { key: KEY }, 'fixture-other')).status).toBe(200)
})

test('with voice off no key can be saved or checked, but saved keys can still be seen', async () => {
  const { send } = harness(200, { ...on, enabled: false })

  expect((await send('GET', '/keys')).json).toEqual({ keys: [] })
  expect((await send('PUT', '/keys/openai', { key: KEY })).status).toBe(404)
  expect((await send('POST', '/keys/openai/test')).status).toBe(404)
})

test('a saved key can be seen and removed with voice off or consent withdrawn, by its owner only', async () => {
  const { deps, send } = harness()

  await send('PUT', '/keys/openai', { key: KEY })
  const off = createMexericaVoiceRoutes(
    { ...on, enabled: false },
    { ...deps, consented: () => Promise.resolve(false) },
  ).onError(errorHandler)
  const remove = (token: string) =>
    off.request('/keys/openai', { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })
  const list = (token: string) =>
    off.request('/keys', { headers: { Authorization: `Bearer ${token}` } })

  expect((await list('nobody')).status).toBe(401)
  expect(((await (await list('fixture-person')).json()) as { keys: unknown[] }).keys).toEqual([
    { provider: 'openai', last4: 'WXYZ', status: 'ok', checkedAt: '2026-12-05T12:00:00.000Z' },
  ])
  expect((await remove('nobody')).status).toBe(401)
  expect(deps.keys.has(`${person}:openai`)).toBe(true)
  expect((await remove('fixture-person')).status).toBe(204)
  expect(deps.keys.has(`${person}:openai`)).toBe(false)
  expect(
    (
      await off.request('/keys/openai/test', {
        method: 'POST',
        headers: { Authorization: 'Bearer fixture-person' },
      })
    ).status,
  ).toBe(403)
})

test('a provider that is limiting requests saves nothing and keeps the old key as it was', async () => {
  const { deps, send } = harness()

  await send('PUT', '/keys/openai', { key: KEY })
  const before = deps.keys.get(`${person}:openai`)

  deps.upstream = () => Promise.resolve(new Response('', { status: 429 }))
  const app = createMexericaVoiceRoutes(on, deps).onError(errorHandler)
  const limited = await app.request('/keys/openai', {
    method: 'PUT',
    headers: { Authorization: 'Bearer fixture-person', 'Content-Type': 'application/json' },
    body: JSON.stringify({ key: `${KEY}-new` }),
  })

  expect(limited.status).toBe(429)
  expect(await limited.json()).toMatchObject({ error: { code: 'voice_provider_limited' } })
  expect(deps.keys.get(`${person}:openai`)).toEqual(before)
})

test('a check of a key replaced meanwhile does not mark the new key', async () => {
  const { deps, send } = harness()

  await send('PUT', '/keys/google', { key: KEY })
  deps.upstream = async () => {
    const replaced = deps.keys.get(`${person}:google`)

    if (replaced) {
      deps.keys.set(`${person}:google`, {
        ...replaced,
        secret: deps.sealer.seal(`${KEY}-new`),
        revision: 'replaced',
        last4: '-new',
      })
    }

    return new Response('', { status: 401 })
  }
  const app = createMexericaVoiceRoutes(on, deps).onError(errorHandler)
  const tested = await app.request('/keys/google/test', {
    method: 'POST',
    headers: { Authorization: 'Bearer fixture-person' },
  })

  expect(await tested.json()).toMatchObject({ key: { last4: '-new', status: 'ok' } })
  expect(deps.keys.get(`${person}:google`)?.status).toBe('ok')
})

test('without the sealing key, keys are not offered and none is sent to a provider', async () => {
  const deps = memoryDeps({
    sealer: {
      seal: () => {
        throw new Error('no key')
      },
      open: () => '',
    },
  })
  let called = false

  deps.upstream = () => {
    called = true

    return Promise.resolve(new Response('{}'))
  }
  const app = createMexericaVoiceRoutes({ ...on, tts: true }, deps).onError(errorHandler)
  const offered = await app.request('/capabilities', {
    headers: { Authorization: 'Bearer fixture-person' },
  })

  expect(await offered.json()).toMatchObject({ voice: { keys: [], tts: [] } })
  const saved = await app.request('/keys/openai', {
    method: 'PUT',
    headers: { Authorization: 'Bearer fixture-person', 'Content-Type': 'application/json' },
    body: JSON.stringify({ key: KEY }),
  })

  expect(saved.status).toBeGreaterThanOrEqual(500)
  expect(called).toBe(false)
})

test('a key is not kept for an account being deleted, even one saved during the request', async () => {
  let pending = false
  const removed: string[] = []
  const deps = memoryDeps({
    deletionPending: () => Promise.resolve(pending),
    removeAll: (userId) => {
      removed.push(userId)
      for (const id of [...deps.keys.keys()]) if (id.startsWith(`${userId}:`)) deps.keys.delete(id)

      return Promise.resolve()
    },
    upstream: () => {
      pending = true

      return Promise.resolve(new Response('{}', { status: 200 }))
    },
  })
  const app = createMexericaVoiceRoutes(on, deps).onError(errorHandler)
  const saved = await app.request('/keys/openai', {
    method: 'PUT',
    headers: { Authorization: 'Bearer fixture-person', 'Content-Type': 'application/json' },
    body: JSON.stringify({ key: KEY }),
  })

  expect(saved.status).toBe(409)
  expect(deps.keys.size).toBe(0)
  const listed = await app.request('/keys', { headers: { Authorization: 'Bearer fixture-person' } })

  expect(listed.status).toBe(409)
  expect(removed.length).toBeGreaterThan(0)
})
