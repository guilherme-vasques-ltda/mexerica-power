// The transcription choice and the Deepgram key on the routes (MEP-944), with stand-ins.
import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { requireAuth } from '@/middleware/auth'
import { memoryDeps } from '@/mexerica/voice/test-doubles'

import { readPreference } from './preferences'
import { createTranscriptionRoutes } from './routes'

import type { PreferenceStore } from './preference-routes'
import type { TranscriptionPreference } from './preferences'
import type { TranscriptionKeyDeps } from './routes'
import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'
import type { Upstream } from '@/mexerica/voice/keys'

useReservedBoundary(noReservedBots)

const owner = { id: new ObjectId().toHexString() }
const tokens: Record<string, object> = {
  'fixture-session': { user: owner, sessionId: 'fixture-app' },
  'fixture-agent-run': { user: owner, sessionId: 'fixture-app', agentRun: true },
}

useIdentity({ authenticateToken: (token) => Promise.resolve((tokens[token] ?? null) as never) })

const on: MexericaTranscriptionSettings = {
  enabled: true,
  managedKey: undefined,
  freeMinutes: 0,
  overageUsdPerHour: null,
  maxFileMinutes: 60,
  maxFileBytes: 1024,
  alertMinutes: null,
  apiUrl: 'https://transcription.test',
  uploadHosts: [],
}
const KEY = 'deepgram-0123456789abcdefWXYZ'

function setup(options: { settings?: MexericaTranscriptionSettings; status?: number } = {}) {
  const seen: { url: string; authorization: string | null }[] = []
  const upstream: Upstream = (url, init) => {
    seen.push({ url, authorization: new Headers(init.headers).get('Authorization') })

    return Promise.resolve(new Response('{"projects":[]}', { status: options.status ?? 200 }))
  }
  const saved = new Map<string, TranscriptionPreference>()
  const preferences: PreferenceStore = {
    get: (userId) => Promise.resolve(saved.get(userId) ?? readPreference(null)),
    save: (userId, change) => {
      const before = saved.get(userId) ?? readPreference(null)
      const after = {
        provider: change.provider ?? before.provider,
        sources: { ...before.sources, ...change.sources } as TranscriptionPreference['sources'],
      }

      saved.set(userId, after)

      return Promise.resolve(after)
    },
  }
  const deps = { ...memoryDeps({ upstream }), preferences } as TranscriptionKeyDeps
  let current = options.settings ?? on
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

const withProviders = async (list: string[], run: () => Promise<void>) => {
  const before = config.mexericaVoice.transcriptionProviders

  Object.assign(config.mexericaVoice, { transcriptionProviders: list })
  try {
    await run()
  } finally {
    Object.assign(config.mexericaVoice, { transcriptionProviders: before })
  }
}

describe('the transcription choice on the routes', () => {
  test('nothing saved reads as today, and the offer names the choice', async () => {
    const { call } = setup()

    expect((await call('GET', '/preferences')).body).toEqual({
      preference: { provider: 'mamute', sources: { whatsapp: true, files: true, meetings: true } },
      providers: ['mamute', 'deepgram'],
    })
    expect((await call('GET', '/capabilities')).body).toMatchObject({
      transcription: {
        choice: {
          version: 1,
          providers: ['mamute', 'deepgram'],
          sources: ['whatsapp', 'files', 'meetings'],
        },
      },
    })
  })

  test('a provider and each source change on their own', async () => {
    const { call } = setup()

    expect((await call('PUT', '/preferences', { provider: 'deepgram' })).status).toBe(200)
    const saved = await call('PUT', '/preferences', { sources: { meetings: false } })

    expect(saved.body).toMatchObject({
      preference: {
        provider: 'deepgram',
        sources: { whatsapp: true, files: true, meetings: false },
      },
    })
  })

  test('an unknown provider or source is refused with its own code', async () => {
    const { call } = setup()

    for (const body of [{ provider: 'acme' }, { sources: { email: true } }, { provider: 7 }]) {
      const refused = await call('PUT', '/preferences', body)

      expect(refused.status).toBe(422)
      expect(refused.body).toMatchObject({ error: { code: 'transcription_preference_invalid' } })
    }
  })

  test('a provider the operator does not list is refused, and its key routes are gone', async () => {
    await withProviders(['mamute'], async () => {
      const { call, seen } = setup()
      const refused = await call('PUT', '/preferences', { provider: 'deepgram' })

      expect(refused.status).toBe(422)
      expect(refused.body).toMatchObject({ error: { code: 'transcription_provider_unavailable' } })
      expect((await call('PUT', '/keys/deepgram', { key: KEY })).status).toBe(404)
      expect(seen).toEqual([])
      expect((await call('GET', '/capabilities')).body).toMatchObject({
        transcription: { choice: { providers: ['mamute'] } },
      })
    })
  })

  test('only the person, never a Bot run, and nothing while transcription is off', async () => {
    const { call, set } = setup()

    expect((await call('GET', '/preferences', undefined, 'fixture-agent-run')).status).toBe(403)
    set({ ...on, enabled: false })
    expect((await call('GET', '/preferences')).status).toBe(404)
    expect((await call('PUT', '/preferences', { provider: 'mamute' })).status).toBe(404)
  })
})

describe("a person's own Deepgram key", () => {
  test('checked with Deepgram, sealed, and shown only by its last four', async () => {
    const { call, seen } = setup()
    const saved = await call('PUT', '/keys/deepgram', { key: KEY })

    expect(saved.status).toBe(200)
    expect(saved.body).toMatchObject({ key: { provider: 'deepgram', last4: 'WXYZ', status: 'ok' } })
    expect(JSON.stringify(saved.body)).not.toContain(KEY)
    expect(seen).toEqual([
      { url: 'https://api.deepgram.com/v1/projects', authorization: `Token ${KEY}` },
    ])
    const listed = await call('GET', '/keys')

    expect(JSON.stringify(listed.body)).not.toContain(KEY)
    expect(listed.body).toMatchObject({ keys: [{ provider: 'deepgram', last4: 'WXYZ' }] })
    expect((await call('DELETE', '/keys/deepgram')).status).toBeLessThan(300)
    expect((await call('GET', '/keys')).body).toEqual({ keys: [] })
  })

  test('a key Deepgram refuses is not saved', async () => {
    const { call } = setup({ status: 401 })
    const refused = await call('PUT', '/keys/deepgram', { key: KEY })

    expect(refused.status).toBe(422)
    expect(JSON.stringify(refused.body)).not.toContain(KEY)
    expect((await call('GET', '/keys')).body).toEqual({ keys: [] })
  })
})
