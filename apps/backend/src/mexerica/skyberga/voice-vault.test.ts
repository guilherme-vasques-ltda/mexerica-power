// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { isPrivateOpenAIRequest } from '@/mexerica/openai-async/privacy'

import { createVoiceVault } from './voice-vault'
import { negotiateVoice } from './voice-vault-openai'
import { registerVoiceVaultRoutes } from './voice-vault-routes'

import type { VoiceVaultOperation, VoiceVaultProof } from './voice-vault'

const actor = { userId: 'person', teamId: 'team', signInId: 'login' }
const input = {
  grant: {
    userId: 'person',
    conversationId: 'chat',
    deviceId: 'mac',
    sessionId: 'skyberga',
    mode: 'show',
    generation: 1,
  },
  config: {
    provider: 'openai_live',
    credentialSource: 'voice_connection',
    voiceEnabled: true,
    videoEnabled: false,
    maxFps: 0,
  },
  streamId: '00000000-0000-4000-8000-000000000001',
} as const
const sdp = [
  'v=0',
  'm=audio 9 UDP/TLS/RTP/SAVPF 111',
  'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
  '',
].join('\r\n')
const fixtureKey = 'fixture-not-an-openai-key'
const path = '/skyberga/live/voice-vault'

function fixture() {
  let now = 100_000
  let upstreamCalls = 0
  const flags = {
    enabled: true,
    allowed: true,
    private: true,
    key: 'first-version' as string | null,
    proof: true as unknown,
    negotiation: 'ok',
    limited: false,
    storeWorking: true,
    onUpstream: () => {},
  }
  const calls: [VoiceVaultOperation, VoiceVaultProof][] = []
  const invalidated: string[] = []
  const usage: number[] = []
  const records = new Map<string, { raw: string; expiresAt: number }>()
  const read = (user: string) => {
    if (!flags.storeWorking) throw new Error('offline')
    const entry = records.get(user)

    return entry && now < entry.expiresAt ? entry.raw : undefined
  }
  const handler = createVoiceVault({
    enabled: () => flags.enabled,
    policy: async () => flags.allowed,
    privateConversation: async () => flags.private,
    key: async () => (flags.key ? { revision: flags.key, open: () => fixtureKey } : null),
    invalidateKey: async (_person, revision) => invalidated.push(revision),
    prove: async (_person, op, proof) => {
      calls.push([op, proof])

      return flags.proof
    },
    reserve: async () => !flags.limited,
    meter: async ({ userId, teamId }, _requestId, seconds) => {
      expect({ userId, teamId }).toEqual({ userId: actor.userId, teamId: actor.teamId })
      usage.push(seconds)
    },
    store: {
      read: async (user) => read(user),
      async swap(user, expected, next) {
        if (read(user) !== expected) return false
        if (next) records.set(user, { raw: next.raw, expiresAt: now + next.ttlMs })
        else records.delete(user)

        return true
      },
    },
    now: () => now,
    negotiate: (key, offer, signal) =>
      negotiateVoice(key, offer, signal, (async (url: string, req: RequestInit) => {
        upstreamCalls++
        flags.onUpstream()
        expect(isPrivateOpenAIRequest()).toBe(true)
        expect(url).toBe('https://api.openai.com/v1/live/sessions')
        expect(req.redirect).toBe('error')
        expect(new Headers(req.headers).get('authorization')).toBe(`Bearer ${fixtureKey}`)
        expect(JSON.parse(req.body as string)).toEqual({
          session: {
            model: 'gpt-live-1.2',
            store: false,
            instructions: expect.stringContaining('cannot see the screen'),
            client: {
              data_channel: {
                allowed_client_events: ['session.close'],
                allowed_server_events: [
                  { type: 'session.started' },
                  { type: 'session.closed' },
                  { type: 'session.input_transcript.delta' },
                  { type: 'session.output_transcript.delta' },
                  { type: 'error' },
                ],
              },
            },
          },
          transport: { type: 'webrtc', sdp },
        })
        if (flags.negotiation === 'timeout') throw new Error('unsent details')
        if (flags.negotiation === '401') return new Response('unsent details', { status: 401 })
        if (flags.negotiation === '502') return new Response('unsent details', { status: 502 })
        const answer = flags.negotiation === 'echo' ? `${sdp}a=ice-pwd:${fixtureKey}\r\n` : sdp

        return Response.json(
          {
            session: { id: 'provider-internal', content: 'never return' },
            transport: { type: 'webrtc', sdp: answer },
          },
          { status: 201 },
        )
      }) as typeof fetch),
  })
  const app: Parameters<typeof registerVoiceVaultRoutes>[0] = new Hono()

  app.use('*', async (c, next) => {
    c.set('userId', c.req.header('x-player') ?? actor.userId)
    c.set('teamId', c.req.header('x-team') ?? actor.teamId)
    if (!c.req.header('x-unsigned')) c.set('sessionId', c.req.header('x-session') ?? actor.signInId)
    if (c.req.header('x-agent-run')) c.set('agentRun', true)
    if (c.req.header('x-cli')) c.set('cliToken', { kind: 'personal' } as never)
    if (c.req.header('x-conversation-agent')) c.set('conversationAgent', {} as never)
    await next()
  })
  registerVoiceVaultRoutes(app, handler)
  const request = (method: string, route: string, body?: object, extra?: Record<string, string>) =>
    app.request(`${path}${route}`, {
      method,
      headers: {
        authorization: 'Bearer test-app-session',
        'content-type': 'application/json',
        ...extra,
      },
      ...(body && { body: JSON.stringify(body) }),
    })
  const offer = async () => {
    const response = await request('POST', '/offer', input)

    expect(response.status).toBe(200)

    return (await response.json()) as { offerId: string; expiresAt: number }
  }
  const start = (offerId: string, overrides = {}, extra?: Record<string, string>) =>
    request('POST', '/session', { ...input, offerId, consent: true, sdp, ...overrides }, extra)
  const active = async () => {
    const response = await start((await offer()).offerId)

    expect(response.status).toBe(200)

    return (await response.json()) as { callId: string; sdp: string; expiresAt: number }
  }

  return {
    flags,
    calls,
    invalidated,
    usage,
    records,
    request,
    offer,
    start,
    active,
    upstreamCalls: () => upstreamCalls,
    advance: (ms: number) => {
      now += ms
    },
  }
}

test('availability and offer use only the owner’s vault without opening media or contacting OpenAI', async () => {
  const f = fixture()
  const available = await f.request('GET', '/availability')

  expect(await available.json()).toEqual({ available: true })
  expect(available.headers.get('cache-control')).toBe('no-store')
  const result = await f.request('POST', '/offer', input)

  expect(await result.json()).toEqual({
    offerId: expect.any(String),
    provider: 'openai',
    model: 'gpt-live-1.2',
    payer: 'personal_openai_api',
    expiresAt: 160_000,
    maxDurationMs: 300_000,
  })
  expect(f.upstreamCalls()).toBe(0)
  expect(f.calls).toEqual([])
  f.flags.key = null
  expect(await (await f.request('GET', '/availability')).json()).toEqual({ available: false })
  expect((await f.request('POST', '/offer', input)).status).toBe(409)
})

test('one consent opens one WebRTC negotiation, renews its lease, and revokes without a sideband', async () => {
  const f = fixture()
  const { offerId } = await f.offer()
  const attempts = await Promise.all([f.start(offerId), f.start(offerId)])

  expect(attempts.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 403])
  const success = attempts.find((r) => r.ok)!
  const result = (await success.json()) as { callId: string; sdp: string; expiresAt: number }

  expect(result).toEqual({ callId: expect.any(String), sdp, expiresAt: 115_000 })
  expect(f.calls).toEqual([
    ['live-voice-vault-claim', { ...input, offerId }],
    ['live-voice-vault-status', { ...input, offerId }],
  ])
  const state = f.records.get(actor.userId)!.raw

  expect(state).not.toContain('sdp')
  expect(state).not.toContain(fixtureKey)
  expect(state).not.toContain('provider-internal')
  const session = `/session/${result.callId}`

  f.advance(5_000)
  expect(await (await f.request('GET', session)).json()).toEqual({
    active: true,
    expiresAt: 120_000,
  })
  f.advance(2_000)
  expect((await f.request('DELETE', session)).status).toBe(204)
  expect((await f.request('DELETE', session)).status).toBe(204)
  expect(f.usage).toEqual([5, 2])
  expect(await (await f.request('GET', session)).json()).toEqual({ active: false })
  expect(f.upstreamCalls()).toBe(1)
})

test.each([
  ['origin', 'null'],
  ['origin', 'https://example.test'],
  ['sec-fetch-site', 'same-origin'],
  ['authorization', ''],
  ['x-unsigned', 'yes'],
  ['x-cli', 'yes'],
  ['x-agent-run', 'yes'],
  ['x-conversation-agent', 'yes'],
] as const)('refuses origins and non-person authentication: %s=%s', async (name, value) => {
  const f = fixture()
  const headers = { [name]: value }

  expect((await f.request('GET', '/availability', undefined, headers)).status).toBe(403)
  expect((await f.request('POST', '/offer', input, headers)).status).toBe(403)
  expect(f.upstreamCalls()).toBe(0)
})

test('rejects another owner, team or login without consuming or stopping the real owner’s call', async () => {
  const f = fixture()

  expect((await f.request('POST', '/offer', input, { 'x-player': 'other' })).status).toBe(403)
  const { offerId } = await f.offer()
  const otherActors = ['x-player', 'x-team', 'x-session']

  for (const name of otherActors)
    expect((await f.start(offerId, {}, { [name]: 'other' })).status).toBe(403)
  const good = await f.start(offerId)

  expect(good.status).toBe(200)
  const session = `/session/${((await good.json()) as { callId: string }).callId}`

  for (const name of otherActors) {
    const headers = { [name]: 'other' }

    expect(await (await f.request('GET', session, undefined, headers)).json()).toEqual({
      active: false,
    })
    expect((await f.request('DELETE', session, undefined, headers)).status).toBe(204)
  }
  expect(await (await f.request('GET', session)).json()).toMatchObject({ active: true })
})

test('declines missing call consent, extra fields, SDP video and offers from an old grant', async () => {
  const f = fixture()
  const { offerId } = await f.offer()

  expect((await f.start(offerId, { consent: false })).status).toBe(400)
  expect((await f.start(offerId, { key: fixtureKey })).status).toBe(400)
  expect((await f.start(offerId, { sdp: `${sdp}m=video 9 UDP/TLS/RTP/SAVPF 96\r\n` })).status).toBe(
    400,
  )
  expect((await f.start(offerId, { grant: { ...input.grant, generation: 2 } })).status).toBe(403)
  expect(
    (await f.start(offerId, { config: { ...input.config, credentialSource: 'byok' } })).status,
  ).toBe(400)
  expect(f.upstreamCalls()).toBe(0)
  f.flags.proof = { grant: input.grant, accepted: true }
  expect((await f.start(offerId)).status).toBe(403)
  expect(f.upstreamCalls()).toBe(0)
})

test('rejects failed policy, shared conversations, expired offers and rotated keys before negotiation', async () => {
  const f = fixture()

  f.flags.private = false
  expect((await f.request('POST', '/offer', input)).status).toBe(403)
  f.flags.private = true
  f.flags.allowed = false
  expect((await f.request('POST', '/offer', input)).status).toBe(403)
  f.flags.allowed = true
  const expired = await f.offer()

  f.advance(60_000)
  expect((await f.start(expired.offerId)).status).toBe(403)
  const { offerId } = await f.offer()

  f.flags.key = 'replacement'
  expect((await f.start(offerId)).status).toBe(403)
  expect(f.upstreamCalls()).toBe(0)
})

test.each(['key', 'proof', 'allowed', 'private', 'enabled'] as const)(
  'revocation of %s makes an existing lease inactive and cannot be undone',
  async (setting) => {
    const f = fixture()
    const { callId } = await f.active()
    const session = `/session/${callId}`
    const previous = f.flags[setting]

    if (setting === 'key') f.flags.key = null
    else f.flags[setting] = false
    expect(await (await f.request('GET', session)).json()).toEqual({ active: false })
    Object.assign(f.flags, { [setting]: previous })
    expect(await (await f.request('GET', session)).json()).toEqual({ active: false })
  },
)

test('withdrawal during the provider request withholds the SDP answer', async () => {
  const f = fixture()

  f.flags.onUpstream = () => {
    f.flags.key = 'rotated-during-opening'
  }
  const response = await f.start((await f.offer()).offerId)

  expect(response.status).toBe(403)
  expect(await response.json()).toEqual({ error: 'live_consent_revoked' })
  expect(f.records.size).toBe(0)
})

test.each([
  ['401', 409],
  ['502', 502],
  ['echo', 502],
  ['timeout', 503],
] as const)(
  'provider failure %s is closed with no provider error or key disclosed',
  async (mode, status) => {
    const f = fixture()

    f.flags.negotiation = mode
    const response = await f.start((await f.offer()).offerId)

    expect(response.status).toBe(status)
    expect(await response.text()).not.toContain(fixtureKey)
    expect(f.invalidated).toEqual(mode === '401' ? ['first-version'] : [])
    expect(f.records.size).toBe(0)
  },
)

test('lease expiry, account rate limit and Redis failure fail closed', async () => {
  const f = fixture()

  f.flags.limited = true
  expect((await f.request('POST', '/offer', input)).status).toBe(429)
  f.flags.limited = false
  const { callId } = await f.active()

  expect((await f.request('POST', '/offer', input)).status).toBe(409)
  f.flags.storeWorking = false
  expect((await f.request('GET', `/session/${callId}`)).status).toBe(503)
  f.flags.storeWorking = true
  f.advance(15_000)
  expect(await (await f.request('GET', `/session/${callId}`)).json()).toEqual({ active: false })
})

test('rolling leases never extend an authorized five-minute call', async () => {
  const f = fixture()
  const { callId } = await f.active()

  for (let i = 0; i < 29; i++) {
    f.advance(10_000)
    expect(await (await f.request('GET', `/session/${callId}`)).json()).toEqual({
      active: true,
      expiresAt: Math.min(400_000, 115_000 + (i + 1) * 10_000),
    })
  }
  f.advance(10_000)
  expect(await (await f.request('GET', `/session/${callId}`)).json()).toEqual({ active: false })
})
