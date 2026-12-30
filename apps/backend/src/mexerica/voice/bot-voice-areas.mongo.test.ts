import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'
import { AppError, errorHandler } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { botToolsCollection, readBotTools, saveBotTools } from '@/mexerica/transcription/bot-tools'

import { ownedBot } from './bot-voice-routes'
import { botVoiceCollection, mongoBotVoiceStore } from './bot-voice-store'
import { VOICE_IMPLEMENTED } from './capabilities'
import { accountDeletionPending } from './key-store'
import { RelaySlots } from './relay/limits'
import { mongoReservePreferences } from './reserve-preferences'
import { createMexericaVoiceRoutes } from './routes'
import { voicePreferenceCollection } from './speech-voices'
import { fakeLiveSocket, gptLiveSays, memoryDeps } from './test-doubles'
import { preflightReserve } from './voice-reserve'

import type { Area, AreaView, SavedArea } from './bot-voice-areas'
import type { VoiceCapabilities, VoiceProvider } from './capabilities'
import type { RelayDeps } from './relay/relay-deps'
import type { VoiceRouteDeps } from './routes'
import type { ReserveView } from './voice-reserve'
import type { MexericaVoiceSettings } from '@/config/mexerica-voice'
import type { AgentConversation } from '@/lib/agent/db'

const id = () => new ObjectId().toHexString()
const [owner, listener, team, otherTeam] = [id(), id(), id(), id()] as const
const [first, second, foreign, archived, other, shared, absent] = Array.from({ length: 7 }, () =>
  crypto.randomUUID(),
) as [string, string, string, string, string, string, string]
const all = [first, second, foreign, archived, other, shared, absent]
const bot = (sessionId: string, userId: string, teamId: string, fields = {}) =>
  ({ sessionId, userId, teamId, avatar: 'fixture', ...fields }) as AgentConversation
const conversations = new Map([
  [first, bot(first, owner, team)],
  [second, bot(second, owner, team)],
  [foreign, bot(foreign, owner, otherTeam)],
  [archived, bot(archived, owner, team, { archivedAt: new Date() })],
  [other, bot(other, listener, team)],
  [shared, bot(shared, owner, team, { avatar: undefined, generalAccess: 'view' })],
])
const tokens = new Map<string, object>([
  ['mine', { user: { id: owner }, sessionId: 'fixture' }],
  ['listener', { user: { id: listener }, sessionId: 'fixture' }],
  ['run', { user: { id: owner }, sessionId: 'fixture', agentRun: true }],
  ['cli', { user: { id: owner }, cliToken: { kind: 'personal' } }],
])
const leftTeam = new Set<string>()

useIdentity({
  authenticateToken: async (token) => (tokens.get(token) ?? null) as never,
  getTeamMembership: async (user, teamId) =>
    ((!leftTeam.has(user) && teamId === team) || (teamId === otherTeam && user === owner)
      ? { role: 'ADMINISTRATOR' }
      : null) as never,
})
useAgentDb({
  getReadableConversation: async (sessionId, user, teamId) => {
    const row = conversations.get(sessionId)

    if (!teamId) return row?.userId === user ? row : null

    return row?.teamId === teamId && (row?.userId === user || row?.generalAccess === 'view')
      ? (row ?? null)
      : null
  },
})

const config: MexericaVoiceSettings = {
  enabled: true,
  tts: true,
  realtime: true,
  stt: false,
  botVoice: true,
  settingsV2: true,
  maxCalls: 10,
  maxCallsPerPerson: 3,
  maxCallSeconds: 1800,
  silenceSeconds: 60,
  silenceMaxSeconds: 120,
}
const provider = { provider: 'xai', model: null, voice: 'eve', tuning: { speed: 1.2 } } as const
const reading = { enabled: true, choice: provider }
const live = {
  enabled: true,
  choice: { provider: 'openai', model: 'gpt-live-1.2', voice: 'marin', tone: 'calm', pace: 'slow' },
  silenceSeconds: 120,
} as const
const tools = { transcription: true, translation: true }
const local = { enabled: true, choice: { provider: 'device', voice: 'Local fixture' } } as const
const pcm = Uint8Array.of(0, 0, 1, 0, 2, 0)
const speech = (name: string) => `/speech${name === 'preview' ? '/preview' : ''}`
const path = (botId: string, area: Area) => `/bots/${botId}/settings/${area}`
const json = <T>(response: Response) => response.json() as Promise<T>
const requests: Record<string, unknown>[] = []
const usage: Parameters<NonNullable<VoiceRouteDeps['meterVoice']>>[0][] = []
const profiles = mongoBotVoiceStore()
const accountRequests = () =>
  db().collection<{ _id: string; status: string }>('account_deletion_requests')

const cleanup = async () => {
  await botVoiceCollection().deleteMany({ _id: { $in: all } })
  await botToolsCollection().deleteMany({ _id: { $in: all } })
  await accountRequests().deleteOne({ _id: owner })
  await voicePreferenceCollection().deleteMany({ _id: { $in: [owner, listener] } })
}

function jsonBody(body: unknown): Record<string, unknown> {
  if (typeof body !== 'string') throw new Error('Expected a JSON provider request')

  return JSON.parse(body) as Record<string, unknown>
}

function harness(overrides: Partial<Parameters<typeof memoryDeps>[0]> = {}, settings = config) {
  const open = fakeLiveSocket((event) =>
    event.type === 'session.close'
      ? [{ type: 'session.closed', usage: { seconds: 3 } }]
      : gptLiveSays([pcm])(event),
  )
  const slots = new RelaySlots(() => ({ maxCalls: 10, maxCallsPerPerson: 3 }))
  const deps = {
    ...memoryDeps({
      ownedBot,
      implemented: VOICE_IMPLEMENTED,
      deletionPending: accountDeletionPending,
      now: () => new Date('2026-12-20T12:00:00Z'),
      botToolOffer: () => ({ translation: true }),
      upstream: async (url, init) => {
        if (url === 'https://api.x.ai/v1/tts') {
          requests.push(jsonBody(init.body))

          return new Response(Uint8Array.of(73, 68, 51, 3))
        }
        if (url === 'https://generativelanguage.googleapis.com/v1beta/interactions') {
          requests.push(jsonBody(init.body))

          return Response.json({
            steps: [{ content: [{ data: Buffer.from(pcm).toString('base64') }] }],
          })
        }
        if (url.startsWith('https://api.elevenlabs.io/v2/voices'))
          return Response.json({ voices: [{ voice_id: 'testvoice123', name: 'My fixture' }] })
        if (url.startsWith('https://api.elevenlabs.io/v1/text-to-speech/')) {
          requests.push(jsonBody(init.body))

          return new Response(Uint8Array.of(73, 68, 51, 3))
        }
        throw new Error('Unexpected provider call in local test')
      },
      openProviderSocket: open.open,
      meterVoice: async (entry) => {
        usage.push(entry)
      },
      ...overrides,
    }),
    bots: profiles,
    relay: {
      slots,
      conversation: async (_c, sessionId) => {
        if (!conversations.has(sessionId)) throw new AppError(404, 'not_found', 'Missing fixture')

        return { teamId: team }
      },
    },
  } satisfies VoiceRouteDeps & { relay: Pick<RelayDeps, 'slots' | 'conversation'> }
  const app = createMexericaVoiceRoutes(settings, deps).onError(errorHandler)
  const send = (
    method: string,
    endpoint: string,
    payload?: unknown,
    token = 'mine',
    scope = team,
  ) =>
    app.request(`${endpoint}${endpoint.includes('?') ? '&' : '?'}teamId=${scope}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    })
  const get = async <A extends Area>(id: string, area: A) =>
    (await send('GET', path(id, area))).json() as Promise<AreaView<A>>
  const save = async <A extends Area>(id: string, area: A, value: unknown, rev?: string) => {
    const ifRevision = rev ?? (await get(id, area)).revision
    const response = await send('PATCH', path(id, area), { value, ifRevision })

    expect(response.status).toBe(200)

    return response.json() as Promise<SavedArea<A>>
  }
  const key = (service: VoiceProvider, userId = owner) =>
    deps.store.put({
      provider: service,
      userId,
      secret: deps.sealer.seal('fixture-only'),
      revision: crypto.randomUUID(),
      last4: '0000',
      status: 'ok',
      checkedAt: new Date(),
      updatedAt: new Date(),
    })

  return { app, send, get, save, key, slots, open, deps }
}

const fallback = {
  primaryProvider: 'xai',
  choice: {
    provider: 'google',
    model: 'gemini-3.8-flash-tts',
    voice: 'Kore',
    tuning: { tone: 'calm' },
  },
  acceptedNoticeVersion: 1,
} as const
const elevenRead = { provider: 'elevenlabs', model: 'eleven_v4', voice: 'testvoice123' } as const
const elevenFallback = { ...fallback, primaryProvider: 'elevenlabs' } as const
const reserveDeps = () => ({
  reservePreferences: mongoReservePreferences(),
  reserveSession: () => Promise.resolve(true),
})
const dnsTemporary = () =>
  Object.assign(new Error('the test resolver is temporarily unavailable'), { code: 'EAI_AGAIN' })

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'voice areas with MongoDB and simulated providers',
  () => {
    beforeAll(async () => {
      await connectDb()
    })
    beforeEach(async () => {
      await cleanup()
      requests.length = 0
      usage.length = 0
      leftTeam.clear()
    })
    afterAll(async () => {
      await cleanup()
      await closeDb()
    })

    test('Bot read-aloud uses the authorized backup after proven pre-send DNS failure, with one sink and one receipt', async () => {
      const queried: string[] = []
      const sent: { route: string; payload: string }[] = []
      const sink = Bun.serve({
        hostname: 'localhost',
        port: 0,
        fetch: async (request) => {
          sent.push({ route: new URL(request.url).pathname, payload: await request.text() })

          return Response.json({
            steps: [{ content: [{ data: Buffer.from(pcm).toString('base64') }] }],
          })
        },
      })

      try {
        const { send, save, key } = harness({
          ...reserveDeps(),
          reserveCheck: preflightReserve((host) => {
            queried.push(host)

            return Promise.reject(dnsTemporary())
          }),
          upstream: (url, init) => fetch(new URL(`/${new URL(url).hostname}`, sink.url), init),
        })

        await Promise.all([key('xai'), key('google')])
        const initial = await save(first, 'readAloud', reading)
        const endpoint = `${path(first, 'readAloud')}?reserveVersion=1`
        const before = await json<{ voice: VoiceCapabilities }>(await send('GET', '/capabilities'))

        expect(before.voice.reserve?.readAloud?.primary).toContain('xai')
        expect(before.voice.reserve?.readAloud?.primary).toContain('elevenlabs')
        expect(before.voice.reserve?.readAloud?.secondary).toContain('elevenlabs')
        const saved = await send('PATCH', endpoint, {
          reserve: fallback,
          ifRevision: initial.view.revision,
        })

        expect(saved.status).toBe(200)
        const { view } = await json<{
          view: { revision: string; reserve: ReserveView<'readAloud'> }
        }>(saved)

        expect(view.reserve.active).toBe(true)
        expect(view.reserve).not.toHaveProperty('acceptedAt')

        const result = await send('POST', '/speech', {
          botId: first,
          text: 'Frase fictícia',
          reserveVersion: 1,
          reserveRevision: view.revision,
        })

        expect(result.status).toBe(200)
        expect(result.headers.get('x-mexerica-voice-reserve')).toBe('used')
        expect(result.headers.get('access-control-expose-headers')).toContain(
          'X-Mexerica-Voice-Reserve',
        )
        expect(
          Buffer.from(await result.arrayBuffer())
            .subarray(0, 4)
            .toString(),
        ).toBe('RIFF')
        expect(queried).toEqual(['api.x.ai'])
        expect(sent).toHaveLength(1)
        expect(sent[0]).toMatchObject({ route: '/generativelanguage.googleapis.com' })
        expect(sent[0]?.payload).toContain('Frase fictícia')
        expect(usage).toHaveLength(1)
        expect(usage[0]).toMatchObject({
          provider: 'google',
          botId: first,
          payerUserId: owner,
          units: { chars: 14 },
        })
      } finally {
        await sink.stop(true)
      }
    })

    test('legacy settings keep Bot backup private and dormant after primary changes; Todos obeys per-Bot CAS', async () => {
      const { send, key, save, get } = harness({
        ...reserveDeps(),
        reserveCheck: preflightReserve(() => Promise.reject(dnsTemporary())),
      })

      await Promise.all([key('xai'), key('google')])
      const a = await save(first, 'readAloud', reading)
      const b = await save(second, 'readAloud', local)
      const batch = await send('POST', '/bots/settings/readAloud/batch?reserveVersion=1', {
        reserve: fallback,
        bots: [
          { botId: first, ifRevision: a.view.revision },
          { botId: second, ifRevision: b.view.revision },
        ],
      })

      expect(await batch.json()).toMatchObject({
        results: [
          { botId: first, ok: true, beforeReserve: null, view: { reserve: { active: true } } },
          { botId: second, ok: false, code: 'voice_reserve_invalid' },
        ],
      })
      const endpoint = `${path(first, 'readAloud')}?reserveVersion=1`

      expect(await get(first, 'readAloud')).not.toHaveProperty('reserve')
      expect((await send('GET', endpoint, undefined, 'listener')).status).toBe(404)
      expect(
        (await send('PATCH', endpoint, { reserve: null, ifRevision: a.view.revision })).status,
      ).toBe(409)
      await save(first, 'readAloud', local)
      await save(first, 'readAloud', reading)
      expect(await (await send('GET', endpoint)).json()).toMatchObject({
        reserve: { active: false, choice: fallback.choice },
      })
    })

    test('ElevenLabs to Google requires a fresh catalogue after preflight, for the Bot and the account', async () => {
      let proof = false
      const hits: string[] = []
      const { send, key, save, deps } = harness({
        ...reserveDeps(),
        reserveCheck: preflightReserve((host) => {
          hits.push(`probe:${host}`)

          return proof ? Promise.reject(dnsTemporary()) : Promise.resolve('fixture')
        }),
        upstream: (url) => {
          if (url.startsWith('https://api.elevenlabs.io/v2/voices')) {
            hits.push('catalogue')

            return Promise.resolve(Response.json({ voices: [{ voice_id: elevenRead.voice }] }))
          }
          if (url.startsWith('https://api.elevenlabs.io/v1/text-to-speech/')) {
            hits.push('primary')

            return Promise.resolve(new Response(Uint8Array.of(73, 68, 51, 3)))
          }
          hits.push('google')

          return Promise.resolve(
            Response.json({
              steps: [{ content: [{ data: Buffer.from(pcm).toString('base64') }] }],
            }),
          )
        },
      })

      await Promise.all([key('elevenlabs'), key('google')])
      await deps.choices.save(owner, 'elevenlabs', elevenRead)
      const main = await save(first, 'readAloud', { enabled: true, choice: elevenRead })
      const configured = await send('PATCH', `${path(first, 'readAloud')}?reserveVersion=1`, {
        reserve: elevenFallback,
        ifRevision: main.view.revision,
      })

      expect(configured.status).toBe(200)
      expect(hits).toEqual(['catalogue', 'catalogue'])
      const { view } = await json<{ view: { revision: string } }>(configured)
      const account = await send('PATCH', '/reserve/readAloud', {
        value: elevenFallback,
        ifRevision: '0',
      })

      expect(account.status).toBe(200)
      expect(hits).toEqual(['catalogue', 'catalogue', 'catalogue'])
      const { revision } = await json<{ revision: string }>(account)
      const fromBot = { botId: first, reserveRevision: view.revision }
      const fromAccount = { provider: 'elevenlabs', reserveRevision: revision }
      const read = (body: typeof fromBot | typeof fromAccount) =>
        send('POST', '/speech', { ...body, text: 'fixture', reserveVersion: 1 })

      hits.splice(0)
      const primary = await read(fromBot)

      expect(primary.headers.get('content-type')).toBe('audio/mpeg')
      expect(primary.headers.get('x-mexerica-voice-reserve')).toBeNull()
      expect(hits).toEqual(['probe:api.elevenlabs.io', 'catalogue', 'primary'])
      proof = true
      for (const source of [fromBot, fromAccount]) {
        hits.splice(0)
        const alternate = await read(source)

        expect(alternate.headers.get('content-type')).toBe('audio/wav')
        expect(alternate.headers.get('x-mexerica-voice-reserve')).toBe('used')
        expect(hits).toEqual(['probe:api.elevenlabs.io', 'catalogue', 'google'])
      }
    })

    test('saving or using an ElevenLabs reserve never trusts a missing voice or a failed catalogue', async () => {
      let result = 'owned'
      const hits: string[] = []
      const { send, key, save, deps } = harness({
        ...reserveDeps(),
        reserveCheck: preflightReserve(() => {
          hits.push('probe')

          return Promise.reject(dnsTemporary())
        }),
        upstream: (url) => {
          if (!url.startsWith('https://api.elevenlabs.io/v2/voices')) {
            hits.push('content')

            return Promise.resolve(new Response(Uint8Array.of(73, 68, 51)))
          }
          hits.push('catalogue')
          if (result === 'owned' || result === 'removed')
            return Promise.resolve(
              Response.json({ voices: result === 'owned' ? [{ voice_id: elevenRead.voice }] : [] }),
            )

          return Promise.resolve(new Response(null, { status: Number(result) }))
        },
      })

      await Promise.all([key('elevenlabs'), key('google')])
      await deps.choices.save(owner, 'elevenlabs', elevenRead)
      const main = await save(first, 'readAloud', { enabled: true, choice: elevenRead })
      const botEndpoint = `${path(first, 'readAloud')}?reserveVersion=1`
      const saveBot = () =>
        send('PATCH', botEndpoint, { reserve: elevenFallback, ifRevision: main.view.revision })
      const saveAccount = () =>
        send('PATCH', '/reserve/readAloud', { value: elevenFallback, ifRevision: '0' })

      result = 'removed'
      expect((await saveBot()).status).toBe(422)
      expect((await saveAccount()).status).toBe(422)
      result = 'owned'
      const { view } = await json<{ view: { revision: string } }>(await saveBot())
      const { revision } = await json<{ revision: string }>(await saveAccount())

      for (const failure of ['removed', '429', '503', '401']) {
        result = failure
        for (const source of [
          { botId: first, reserveRevision: view.revision },
          { provider: 'elevenlabs', reserveRevision: revision },
        ]) {
          await key('elevenlabs')
          hits.splice(0)
          const response = await send('POST', '/speech', {
            ...source,
            text: 'fixture',
            reserveVersion: 1,
          })

          expect(response.status).not.toBe(200)
          expect(response.headers.get('x-mexerica-voice-reserve')).toBeNull()
          expect(hits).toEqual(['probe', 'catalogue'])
        }
      }
      expect(usage).toHaveLength(0)
    })

    test('ambiguous, partial and revoked attempts never send to the reserve; an accepted malformed response still meters the primary', async () => {
      const hits: string[] = []
      let proof = false
      let alive = true
      let kind: 'status' | 'partial' | 'malformed' = 'status'
      const { send, key } = harness({
        ...reserveDeps(),
        reserveSession: () => Promise.resolve(alive),
        reserveCheck: preflightReserve(() =>
          proof ? Promise.reject(dnsTemporary()) : Promise.resolve('test'),
        ),
        upstream: async (url) => {
          hits.push(new URL(url).hostname)
          if (kind === 'status') return new Response(null, { status: 503 })
          if (kind === 'partial')
            return new Response(
              new ReadableStream({
                pull: (stream) => {
                  stream.enqueue(Uint8Array.of(73, 68, 51))
                  stream.error(new Error('truncated fixture'))
                },
              }),
            )

          return Response.json({ steps: [] })
        },
      })

      await Promise.all([key('xai'), key('google')])
      const endpoint = '/reserve/readAloud'
      const saved = await send('PATCH', endpoint, { value: fallback, ifRevision: '0' })

      expect(saved.status).toBe(200)
      const { revision } = await json<{ revision: string }>(saved)
      const run = () =>
        send('POST', '/speech', {
          provider: 'xai',
          text: 'fixture',
          reserveVersion: 1,
          reserveRevision: revision,
        })

      expect((await run()).status).toBe(503)
      kind = 'partial'
      const partial = await run()

      expect(partial.status).toBe(200)
      await expect(partial.arrayBuffer()).rejects.toThrow()
      proof = true
      alive = false
      expect((await run()).status).toBe(401)
      expect(hits).toEqual(['api.x.ai', 'api.x.ai'])

      kind = 'malformed'
      proof = false
      const second = await send('PATCH', endpoint, {
        value: { primaryProvider: 'google', choice: provider, acceptedNoticeVersion: 1 },
        ifRevision: revision,
      })
      const next = await json<{ revision: string }>(second)

      expect(
        (
          await send('POST', '/speech', {
            provider: 'google',
            text: 'fixture',
            reserveVersion: 1,
            reserveRevision: next.revision,
          })
        ).status,
      ).toBe(503)
      expect(usage.filter((entry) => entry.provider === 'google')).toMatchObject([
        { ok: false, units: { chars: 7 } },
      ])
      expect(hits).toEqual(['api.x.ai', 'api.x.ai', 'generativelanguage.googleapis.com'])
    })

    test('dictation uploads the original recording at most once after proof, and an unmarked request stays legacy', async () => {
      const destinations: string[] = []
      let probes = 0
      const { app, send, key } = harness(
        {
          ...reserveDeps(),
          reserveCheck: preflightReserve(() => {
            probes += 1

            return Promise.reject(dnsTemporary())
          }),
          upstream: async (url) => {
            destinations.push(new URL(url).hostname)

            return url.includes('googleapis')
              ? Response.json({ output_text: 'resultado' })
              : Response.json({ text: 'original' })
          },
        },
        { ...config, stt: true, dictationProviders: ['xai', 'google'] },
      )

      await Promise.all([key('xai'), key('google')])
      const configured = await send('PATCH', '/reserve/dictation', {
        ifRevision: '0',
        value: { primaryProvider: 'xai', choice: { provider: 'google' }, acceptedNoticeVersion: 1 },
      })

      expect(configured.status).toBe(200)
      const { revision } = await json<{ revision: string }>(configured)
      const submit = (marked: boolean) => {
        const form = new FormData()

        form.set('provider', 'xai')
        form.set('file', new File([pcm], 'fixture.wav', { type: 'audio/wav' }))
        form.set('seconds', '3')
        if (marked) {
          form.set('reserveVersion', '1')
          form.set('reserveRevision', revision)
        }

        return app.request('/transcription', {
          method: 'POST',
          headers: { Authorization: 'Bearer mine' },
          body: form,
        })
      }
      const legacy = await submit(false)

      expect(await legacy.json()).toMatchObject({ text: 'original' })
      expect(legacy.headers.get('x-mexerica-voice-reserve')).toBeNull()
      const result = await submit(true)

      expect(result.status).toBe(200)
      expect(await result.json()).toMatchObject({ text: 'resultado' })
      expect(result.headers.get('x-mexerica-voice-reserve')).toBe('used')
      expect(probes).toBe(1)
      expect(destinations).toEqual(['api.x.ai', 'generativelanguage.googleapis.com'])
      expect(usage).toMatchObject([
        { provider: 'xai', service: 'voice-dictation', units: { seconds: 3 } },
        { provider: 'google', service: 'voice-dictation', units: { seconds: 3 } },
      ])
    })

    test('account reserve needs the current notice and revision and a working key for both sides', async () => {
      let onProbe = () => Promise.resolve()
      const { send, key, deps } = harness({
        ...reserveDeps(),
        reserveCheck: preflightReserve(async () => {
          await onProbe()
          throw dnsTemporary()
        }),
      })

      await Promise.all([key('xai'), key('google')])
      const endpoint = '/reserve/readAloud'
      const update = (value: unknown, ifRevision = '0', token = 'mine') =>
        send('PATCH', endpoint, { value, ifRevision }, token)
      const refused = await update({ ...fallback, acceptedNoticeVersion: 0 })

      expect(await refused.json()).toMatchObject({
        error: { code: 'voice_reserve_notice_required' },
      })
      const saved = await update(fallback)

      expect(saved.status).toBe(200)
      const { revision } = await json<{ revision: string }>(saved)

      expect(await (await send('GET', endpoint, undefined, 'listener')).json()).toEqual({
        value: null,
        revision: '0',
      })
      expect((await update(null)).status).toBe(409)

      onProbe = async () => {
        await deps.store.remove(owner, 'google')
      }
      const result = await send('POST', '/speech', {
        provider: 'xai',
        text: 'fixture',
        reserveVersion: 1,
        reserveRevision: revision,
      })

      expect(await result.json()).toMatchObject({ error: { code: 'voice_key_missing' } })
      expect(requests).toHaveLength(0)
      expect(usage).toHaveLength(0)
    })

    test('a later speech chunk cannot switch to a different saved voice during playback', async () => {
      const { send, key, save } = harness()

      await key('xai')
      const { view } = await save(first, 'readAloud', reading)
      const payload = { botId: first, text: 'First part', ifRevision: view.revision }

      expect((await send('POST', '/speech', payload)).status).toBe(200)
      await save(first, 'readAloud', local)
      const next = await send('POST', '/speech', { ...payload, text: 'Second part' })

      expect(next.status).toBe(409)
      expect(requests).toHaveLength(1)
      expect(usage).toHaveLength(1)
    })

    test('the additive offer uses only supported controls on models already announced', async () => {
      const { send } = harness()
      const { voice } = await json<{ voice: VoiceCapabilities }>(await send('GET', '/capabilities'))

      expect(voice.botVoiceAreas?.dictationModels).toEqual({})
      const enabled = harness({}, { ...config, stt: true, dictationProviders: ['openai'] })
      const dictation = await json<{ voice: VoiceCapabilities }>(
        await enabled.send('GET', '/capabilities'),
      )

      expect(dictation.voice.botVoiceAreas?.dictationModels).toEqual({ openai: 'gpt-transcribe' })
      expect(voice.botVoice).toBe(1)
      expect(voice.botVoiceAreas).toMatchObject({
        version: 1,
        maxBots: 50,
        tools: { translation: true },
      })
      expect(voice.botVoiceAreas?.tuning.readAloud).toContainEqual({
        provider: 'elevenlabs',
        model: 'eleven_v4',
        controls: {
          stability: { min: 0, max: 1, step: 0.01 },
          similarity: { min: 0, max: 1, step: 0.01 },
        },
      })
      expect(voice.botVoiceAreas?.tuning.readAloud.map((row) => row.model)).not.toContain(
        'eleven_multilingual_v2',
      )
      expect(voice.botVoiceAreas?.tuning.live.map((row) => row.provider)).toEqual(['openai'])
      const old = harness({}, { ...config, botVoice: false })
      const legacy = harness({}, { ...config, settingsV2: false })
      const legacyOffer = await json<{ voice: VoiceCapabilities }>(
        await legacy.send('GET', '/capabilities'),
      )

      expect(legacyOffer.voice.botVoice).toBe(1)
      expect(legacyOffer.voice.botVoiceAreas).toBeUndefined()
      expect(legacyOffer.voice.reserve).toBeUndefined()
      expect((await legacy.send('GET', path(first, 'readAloud'))).status).toBe(404)

      expect(
        (await json<{ voice: VoiceCapabilities }>(await old.send('GET', '/capabilities'))).voice
          .botVoiceAreas,
      ).toBeUndefined()
      expect((await old.send('GET', path(first, 'readAloud'))).status).toBe(404)
      expect((await old.send('POST', '/speech/preview', { choice: provider })).status).toBe(404)
    })

    test('different areas can create a profile concurrently and a stale write to the same area loses', async () => {
      const { get, send, save, key } = harness()

      await key('openai')
      const read = await get(first, 'readAloud')
      const call = await get(first, 'live')
      const writes = await Promise.all([
        send('PATCH', path(first, 'readAloud'), { value: local, ifRevision: read.revision }),
        send('PATCH', path(first, 'live'), { value: live, ifRevision: call.revision }),
      ])

      expect(writes.map((response) => response.status)).toEqual([200, 200])
      expect((await get(first, 'live')).value).toEqual(live)
      expect((await get(first, 'readAloud')).value).toEqual(local)
      expect((await send('PUT', `/bots/${first}`, { mode: 'default', speaks: false })).status).toBe(
        200,
      )
      expect(await (await send('GET', `/bots/${first}`)).json()).toMatchObject({
        voice: { mode: 'default', speaks: false },
      })
      expect((await get(first, 'live')).value).toEqual(live)
      expect((await get(first, 'readAloud')).value).toEqual(local)
      const rev = (await get(first, 'readAloud')).revision
      const same = await Promise.all([
        send('PATCH', path(first, 'readAloud'), {
          value: { ...local, enabled: false },
          ifRevision: rev,
        }),
        send('PATCH', path(first, 'readAloud'), { value: null, ifRevision: rev }),
      ])

      expect(same.map((response) => response.status).sort((a, b) => a - b)).toEqual([200, 409])
      const reset = await save(first, 'readAloud', null)

      expect(reset.view).toMatchObject({ inherited: true, value: { enabled: false, choice: null } })
      expect((await get(first, 'live')).value).toEqual(live)
    })

    test('Todos uses only authorized live IDs and undo never overwrites a later edit', async () => {
      const { get, save, send } = harness()
      const initial = await save(first, 'readAloud', local)
      const former = await get(second, 'readAloud')
      const body = {
        value: { enabled: false, choice: null },
        bots: [
          { botId: first, ifRevision: initial.view.revision },
          { botId: second, ifRevision: former.revision },
          ...[archived, foreign, other, shared, absent].map((botId) => ({
            botId,
            ifRevision: former.revision,
          })),
        ],
      }
      const duplicates = await send('POST', '/bots/settings/readAloud/batch', {
        ...body,
        bots: [body.bots[0], body.bots[0]],
      })
      const tooMany = await send('POST', '/bots/settings/readAloud/batch', {
        ...body,
        bots: Array.from({ length: 51 }, (_, i) => ({ botId: String(i), ifRevision: '0' })),
      })

      expect([duplicates.status, tooMany.status]).toEqual([422, 422])
      type Result = ({ ok: true } & SavedArea<'readAloud'>) | { ok: false; code: string }
      const { results } = await json<{ results: Result[] }>(
        await send('POST', '/bots/settings/readAloud/batch', body),
      )
      const [appliedFirst, appliedSecond] = results

      expect(results.map((x) => x.ok)).toEqual([true, true, false, false, false, false, false])
      expect(results.slice(2).map((x) => !x.ok && x.code)).toEqual(Array(5).fill('not_found'))
      if (!appliedFirst?.ok || !appliedSecond?.ok)
        throw new Error('The owned fixtures did not save')
      expect(
        await (await send('GET', `/bots/settings/readAloud?ids=${all.join(',')}`)).json(),
      ).toEqual({ bots: { [first]: appliedFirst.view, [second]: appliedSecond.view } })
      expect(await botVoiceCollection().countDocuments({ _id: { $in: all } })).toBe(2)
      expect((await get(first, 'live')).value).toEqual({ enabled: true, choice: null })
      await save(first, 'readAloud', { ...local, enabled: false })
      const stale = await send('PATCH', path(first, 'readAloud'), {
        value: appliedFirst.before,
        ifRevision: appliedFirst.view.revision,
      })

      expect(stale.status).toBe(409)
      expect((await json<{ error: { code: string } }>(stale)).error.code).toBe('bot_voice_conflict')
      expect(
        (await save(second, 'readAloud', appliedSecond.before, appliedSecond.view.revision)).view,
      ).toMatchObject({ inherited: true, value: { enabled: true, choice: null } })
    })

    test('new tools use the existing execution permissions and old writes invalidate undo', async () => {
      const { get, save, send } = harness()
      const target = { botId: first, teamId: team, ownerId: owner }
      const result = await save(first, 'tools', tools)

      expect(result.before).toBeNull()
      expect(await readBotTools(first, owner)).toEqual(tools)
      expect(await readBotTools(first, listener)).toEqual({
        transcription: false,
        translation: false,
      })
      expect((await get(first, 'readAloud')).inherited).toBe(true)
      await saveBotTools(target, { transcription: false, translation: true }, new Date())
      expect(
        (
          await send('PATCH', path(first, 'tools'), {
            value: null,
            ifRevision: result.view.revision,
          })
        ).status,
      ).toBe(409)
      expect(await readBotTools(first, owner)).toEqual({ transcription: false, translation: true })
      await save(first, 'tools', null)
      expect(await readBotTools(first, owner)).toEqual({ transcription: false, translation: false })
      expect(
        (await harness({ botToolOffer: () => undefined }).send('GET', path(first, 'tools'))).status,
      ).toBe(404)
    })

    test('a new owner reads defaults and can configure the Bot without adopting private settings', async () => {
      const { key, save, send } = harness()

      await key('openai')
      await save(first, 'readAloud', local)
      await save(first, 'live', live)
      await save(first, 'tools', tools)
      conversations.set(first, bot(first, listener, team))
      try {
        const read = await json<AreaView<'readAloud'>>(
          await send('GET', path(first, 'readAloud'), undefined, 'listener'),
        )
        const tool = await json<AreaView<'tools'>>(
          await send('GET', path(first, 'tools'), undefined, 'listener'),
        )

        expect(read).toMatchObject({ inherited: true, value: { enabled: true, choice: null } })
        expect(tool.value).toEqual({ transcription: false, translation: false })
        expect((await send('GET', path(first, 'readAloud'))).status).toBe(404)
        expect(
          (
            await send(
              'PATCH',
              path(first, 'readAloud'),
              {
                value: { ...local, enabled: false },
                ifRevision: read.revision,
              },
              'listener',
            )
          ).status,
        ).toBe(200)
        expect(
          (
            await send(
              'PATCH',
              path(first, 'tools'),
              {
                value: { transcription: true, translation: false },
                ifRevision: tool.revision,
              },
              'listener',
            )
          ).status,
        ).toBe(200)
        expect(await botVoiceCollection().findOne({ _id: first })).not.toHaveProperty('live')
        expect(await readBotTools(first, owner)).toEqual({
          transcription: false,
          translation: false,
        })
        expect(await readBotTools(first, listener)).toEqual({
          transcription: true,
          translation: false,
        })
      } finally {
        conversations.set(first, bot(first, owner, team))
      }
    })

    test('read and preview synthesize with the same real provider fields and meter only counts', async () => {
      const { get, save, send, key } = harness()

      await key('xai')
      await save(first, 'readAloud', reading)
      expect((await get(first, 'readAloud')).value).toEqual(reading)
      const read = await send('POST', speech('read'), { botId: first, text: 'A fixture reply' })
      const preview = await send('POST', speech('preview'), { choice: provider, language: 'pt-BR' })

      expect([read.status, preview.status]).toEqual([200, 200])
      expect(read.headers.get('Content-Type')).toBe('audio/mpeg')
      expect(preview.headers.get('Cache-Control')).toBe('no-store')
      expect([...new Uint8Array(await read.arrayBuffer())]).toEqual([73, 68, 51, 3])
      expect(requests).toMatchObject([{ text: 'A fixture reply', speed: 1.2 }, { speed: 1.2 }])
      expect(requests[1]?.text).not.toBe('A fixture reply')
      expect(usage).toHaveLength(2)
      expect(usage[0]).toMatchObject({ payerUserId: owner, botId: first, units: { chars: 15 } })
      expect(usage[1]).toMatchObject({ payerUserId: owner, provider: 'xai' })
      expect(
        usage.every((entry) => !('text' in entry) && !('audio' in entry) && !('key' in entry)),
      ).toBe(true)
    })

    test('Gemini outputs PCM WAV with documented annotations; v4 rejects fake speed and checks own voice', async () => {
      const { key, send } = harness()
      const google = {
        provider: 'google',
        model: 'gemini-3.8-flash-tts',
        voice: 'Kore',
        tuning: { tone: 'formal', pace: 'slow' },
      }
      const eleven = {
        provider: 'elevenlabs',
        model: 'eleven_v4',
        voice: 'testvoice123',
        tuning: { stability: 0.4, similarity: 0.8 },
      }

      await key('google')
      await key('elevenlabs')
      const sample = (choice: unknown) =>
        send('POST', '/speech/preview', { choice, language: 'pt-BR' })
      const wav = await sample(google)

      expect(wav.status).toBe(200)
      expect(wav.headers.get('Content-Type')).toBe('audio/wav')
      const bytes = Buffer.from(await wav.arrayBuffer())

      expect(bytes.toString('ascii', 0, 4)).toBe('RIFF')
      expect(bytes.readUInt32LE(24)).toBe(24_000)
      expect(bytes.subarray(44)).toEqual(Buffer.from(pcm))
      expect(requests[0]).toMatchObject({
        store: false,
        input: [
          {
            content: [
              {
                annotations: [
                  { type: 'speech_metadata', style: expect.stringContaining('slowly') },
                ],
              },
            ],
          },
        ],
      })
      expect((await sample({ ...eleven, tuning: { speed: 1.1 } })).status).toBe(422)
      expect((await sample({ ...eleven, voice: 'wrongvoice42' })).status).toBe(422)
      expect((await sample(eleven)).status).toBe(200)
      expect(requests[1]).toHaveProperty('voice_settings', {
        stability: 0.4,
        similarity_boost: 0.8,
      })
      expect(requests).toHaveLength(2)
    })

    test('a listener, another team, a CLI/run token and a missing key never cause Bot spend', async () => {
      const { deps, save, send, key } = harness()

      await key('xai')
      await save(first, 'readAloud', reading)
      await deps.store.remove(owner, 'xai')
      await key('xai', listener)
      expect((await send('GET', path(first, 'readAloud'), undefined, 'listener')).status).toBe(404)
      expect(
        (await send('GET', path(first, 'readAloud'), undefined, 'mine', otherTeam)).status,
      ).toBe(404)
      const payload = { botId: first, text: 'A fixture reply' }

      expect((await send('POST', '/speech', payload, 'listener')).status).toBe(404)
      expect(
        (await send('POST', '/speech', { ...payload, botId: shared }, 'listener')).status,
      ).toBe(404)
      expect((await send('POST', '/speech', payload, 'run')).status).toBe(403)
      expect((await send('POST', '/speech', payload, 'cli')).status).toBe(403)
      expect((await send('POST', '/speech', payload)).status).toBe(409)
      expect(requests).toEqual([])
      expect(usage).toEqual([])
      expect(
        (await send('POST', '/speech', { provider: 'xai', text: payload.text }, 'listener')).status,
      ).toBe(200)
      expect(usage[0]).toMatchObject({ payerUserId: listener })
    })

    test('an owner who left the team cannot use its settings through a personal-scope fallback', async () => {
      const { key, save, send } = harness()

      await key('xai')
      const saved = await save(first, 'readAloud', reading)

      leftTeam.add(owner)
      expect((await send('GET', path(first, 'readAloud'))).status).toBe(404)
      expect((await send('GET', `/bots/${first}`)).status).toBe(404)
      expect(
        (
          await send('PATCH', path(first, 'readAloud'), {
            value: null,
            ifRevision: saved.view.revision,
          })
        ).status,
      ).toBe(404)
      expect(
        (await send('POST', '/speech', { botId: first, text: 'A fixture reply' })).status,
      ).toBe(404)
      expect(requests).toEqual([])
      expect(usage).toEqual([])
    })

    test('a reached monthly cap or speech rate limit refuses both Bot speech and new previews before spend', async () => {
      const capped = harness(
        {
          cost: {
            caps: { read: async () => 0.01, save: async () => {} },
            usage: async () => [
              { block: 'readAloud', provider: 'xai', model: null, amount: 10_000, uses: 1 },
            ],
          },
        },
        { ...config, cost: true },
      )

      await capped.key('xai')
      await capped.key('openai')
      await capped.save(first, 'readAloud', reading)
      const payload = { botId: first, text: 'A fixture reply' }
      const draft = { choice: provider, language: 'pt-BR' }
      const refused = await Promise.all([
        capped.send('POST', '/speech', payload),
        capped.send('POST', '/speech/preview', draft),
        capped.send('POST', '/realtime/openai/preview', { language: 'pt-BR' }),
      ])

      expect(refused.map((response) => response.status)).toEqual([429, 429, 429])
      expect(capped.open.opened.opens).toBe(0)
      const limited = harness()

      await limited.key('xai')
      limited.deps.store.reserve = async () => false
      expect((await limited.send('POST', '/speech', payload)).status).toBe(429)
      expect((await limited.send('POST', '/speech/preview', draft)).status).toBe(429)
      expect(requests).toEqual([])
      expect(usage).toEqual([])
    })

    test('a live draft and an opted-in call use the same choice; legacy call path still works', async () => {
      const { key, save, send, slots, open } = harness()

      await key('openai')
      await save(first, 'live', live)
      const payload = { sessionId: first, provider: 'openai', language: 'pt-BR', voice: 'cedar' }
      const response = await send('POST', '/relay/calls', { ...payload, useBotSettings: true })
      const { call } = await json<{ call: { id: string } }>(response)

      expect(response.status).toBe(200)
      expect(call).toMatchObject({
        protocol: 1,
        audio: 'pcm16-24k',
        limits: { silenceSeconds: 120 },
      })
      expect(slots.take(call.id, owner)).toMatchObject({
        voice: 'marin',
        model: 'gpt-live-1.2',
        delivery: { tone: 'calm', pace: 'slow' },
      })
      const sample = await send('POST', '/realtime/openai/preview', {
        model: live.choice.model,
        voice: live.choice.voice,
        tone: 'calm',
        pace: 'slow',
        language: 'pt-BR',
      })

      expect(sample.status).toBe(200)
      expect(Buffer.from(await sample.arrayBuffer()).subarray(44)).toEqual(Buffer.from(pcm))
      expect(open.opened.sent[0]).toMatchObject({
        session: {
          store: false,
          instructions: expect.stringContaining('calm and relaxed'),
          audio: { output: { voice: 'marin' } },
        },
      })
      expect(usage).toEqual([
        expect.objectContaining({
          service: 'voice-live',
          payerUserId: owner,
          units: { seconds: 3 },
        }),
      ])
      await save(first, 'live', { enabled: false, choice: null })
      expect(
        (await send('POST', '/relay/calls', { ...payload, useBotSettings: true })).status,
      ).toBe(422)
      expect((await send('POST', '/relay/calls', payload)).status).toBe(200)
      expect(open.opened.opens).toBe(1)
    })

    test('account erasure refuses changes and the stores remove late writes', async () => {
      const { send, get, save } = harness()

      await save(first, 'tools', tools)
      const read = await get(second, 'readAloud')

      await accountRequests().insertOne({ _id: owner, status: 'pending' })
      expect(
        (
          await send('PATCH', path(second, 'readAloud'), {
            value: local,
            ifRevision: read.revision,
          })
        ).status,
      ).toBe(409)
      await expect(
        profiles.saveArea(
          { botId: second, userId: owner, teamId: team },
          'readAloud',
          local,
          read.revision,
        ),
      ).rejects.toMatchObject({ code: 'account_deletion_pending' })
      await expect(
        saveBotTools({ botId: first, ownerId: owner, teamId: team }, tools, new Date()),
      ).rejects.toMatchObject({ code: 'account_deletion_pending' })
      expect(await botVoiceCollection().countDocuments({ userId: owner })).toBe(0)
      expect(await botToolsCollection().countDocuments({ ownerId: owner })).toBe(0)
    })
  },
)
