// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { VOICE_CONNECTION_PAYER } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { LiveConfig, SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.4.ts'
import { AI_CONSENT_VERSION } from '../../../../shared/mexerica/ai-consent.ts'
import { AuthSession } from '../../../auth-session.ts'
import { routeFetchThroughChromium } from '../../chromium-fetch.ts'
import { createVoiceVault } from './voice-vault.ts'
import { voiceVaultApi } from './voice-vault-api.ts'
import { LiveFault, refused } from './live-transport.ts'
import { voiceDeferred } from './voice-deferred.ts'
import type { Events } from './live-transport.ts'
import type { OpenVoiceMedia } from './voice-media-window.ts'
import type { Net } from 'electron'

const scope = { sessionId: 'session-fixture', generation: 2 }
const grant: SkybergaGrant = {
  ...scope,
  userId: 'subject-fixture',
  conversationId: 'conversation-fixture',
  deviceId: 'desktop-fixture',
  mode: 'show',
}
const config: LiveConfig = {
  provider: 'openai_live',
  credentialSource: 'voice_connection',
  voiceEnabled: true,
  videoEnabled: false,
  maxFps: 0,
}
const sdp =
  'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n'
const latency = () => new Promise<void>((resolve) => setImmediate(resolve))

function fixture() {
  const auth = new AuthSession('https://server.example.invalid')

  auth.set('fixture-session', grant.userId)
  const requests: { url: string; method?: string; body?: Record<string, unknown> }[] = []
  const marks: string[] = []
  const failure: { value?: 'mic' | 'negotiation' } = {}
  const reply = { base: 0, advertised: true, active: true, availability: 'available' }
  const control = { admitted: true, now: 10, hanging: false, allowStart: true }
  const late = voiceDeferred<Response>()
  const renewal = voiceDeferred<Response>()
  const media: OpenVoiceMedia = (permitted) => {
    assert.equal(permitted(), true)
    marks.push('media')
    const micDenied = failure.value === 'mic'
    const gone = voiceDeferred<void>()

    return {
      offer: micDenied
        ? Promise.reject(new LiveFault('live_mic_permission_denied'))
        : Promise.resolve(sdp),
      ready: Promise.resolve(),
      gone: gone.promise,
      answer(answer) {
        assert.equal(answer, sdp)
        assert.equal(permitted(), true)
        marks.push('answer')
      },
      activate(ms) {
        assert.ok(ms > 0 && ms <= 15_000)
        marks.push('activate')
      },
      renew(ms) {
        assert.ok(ms > 0 && ms <= 15_000)
        marks.push('renew')
      },
      interrupt() {
        marks.push('interrupt')
      },
      close(immediate) {
        marks.push(immediate ? 'destroy' : 'close')
        gone.resolve()
      },
    }
  }
  let offerId = 0
  const send: typeof fetch = async (url, init) => {
    const pathname = new URL(String(url)).pathname
    const method = init?.method
    const body =
      typeof init?.body === 'string'
        ? (JSON.parse(init.body) as Record<string, unknown>)
        : undefined

    assert.equal(new Headers(init?.headers).has('origin'), false)
    assert.equal(init?.redirect, 'error')
    requests.push({ url: pathname, method, body })
    if (pathname.endsWith('/availability')) {
      if (reply.availability === 'old') return new Response(null, { status: 404 })
      if (reply.availability === 'denied') return new Response(null, { status: 403 })
      if (reply.availability === 'offline') return new Response(null, { status: 503 })

      return Response.json({ available: reply.availability === 'available' })
    }
    if (pathname.endsWith('/status'))
      return Response.json({ enabled: true, ...(reply.advertised && { voiceVaultWebRTC: 1 }) })
    if (pathname.endsWith('/offer')) {
      assert.deepEqual(Object.keys(body ?? {}).sort(), ['config', 'grant', 'streamId'])

      return Response.json({
        offerId: 'offer-' + ++offerId,
        provider: 'openai',
        model: 'gpt-live-1.2',
        payer: VOICE_CONNECTION_PAYER,
        expiresAt: 1,
        maxDurationMs: 300_000,
      })
    }
    if (method === 'POST' && pathname.endsWith('/session') && body) {
      assert.deepEqual(Object.keys(body).sort(), [
        'config',
        'consent',
        'grant',
        'offerId',
        'sdp',
        'streamId',
      ])
      assert.equal(body.sdp, sdp)
      assert.equal(body.consent, true)
      assert.equal(
        vault.authorize('live-voice-vault-status', grant, config, body.streamId, body.offerId),
        false,
      )
      assert.equal(
        vault.authorize('live-voice-vault-claim', grant, config, body.streamId, body.offerId),
        true,
      )
      assert.equal(
        vault.authorize('live-voice-vault-claim', grant, config, body.streamId, body.offerId),
        false,
      )
      assert.equal(
        vault.authorize('live-voice-vault-status', grant, config, body.streamId, body.offerId),
        true,
      )
      if (!control.allowStart) return late.promise
      if (failure.value === 'negotiation')
        return Response.json({ error: 'openai_live_disconnected' }, { status: 502 })

      return Response.json({ callId: 'call-fixture', sdp, expiresAt: ++reply.base })
    }
    if (method === 'DELETE') {
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer fixture-session')

      return new Response(null, { status: 204 })
    }
    if (method === 'GET' && pathname.endsWith('/session/call-fixture')) {
      if (control.hanging) return renewal.promise

      return Response.json(
        reply.active ? { active: true, expiresAt: ++reply.base } : { active: false },
      )
    }

    return new Response(null, { status: 404 })
  }
  const vault = createVoiceVault({
    identity: () => ({ auth: auth.context(), teamId: 'team-fixture' }),
    admits: (request) =>
      control.admitted && request.generation === grant.generation ? grant : null,
    streamMatches: () => control.admitted,
    media,
    fetch: send,
    now: () => control.now,
  })
  const events: Events = {
    audio: () => assert.fail('PCM must never cross Electron main'),
    voice: () => {},
    done: () => {},
    tool: async () => refused('invalid_request'),
    disconnected: (reason) => marks.push(reason ?? 'disconnected'),
  }
  const prepare = (request = scope) => vault.prepare(request, config)
  const connect = (offerId: string, signal = new AbortController().signal) =>
    vault.connect(grant, config, { offerId, payer: VOICE_CONNECTION_PAYER }, signal, events)

  return {
    auth,
    send,
    vault,
    prepare,
    connect,
    requests,
    marks,
    reply,
    control,
    failure,
    late,
    renewal,
  }
}

test('N−1 advertises nothing, opens nothing, and availability makes no call', async () => {
  const f = fixture()

  f.reply.advertised = false
  assert.equal(await f.prepare(), null)
  await assert.rejects(f.connect('unknown-fixture'), { message: 'live_consent_revoked' })
  const api = voiceVaultApi({ auth: f.auth.context(), teamId: 'team-fixture' }, f.send)

  for (const [backend, desktop] of [
    ['available', 'available'],
    ['absent', 'not_connected'],
    ['old', 'server_unsupported'],
    ['denied', 'not_authorized'],
    ['offline', 'unavailable'],
  ]) {
    f.reply.availability = backend!
    assert.equal(await api.availability(), desktop)
  }
  assert.ok(f.requests.every((request) => request.method === 'GET'))
  assert.deepEqual(f.marks, [])
})

test('one consent starts only one audio peer, polls and closes it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const f = fixture()
  const beforeOffer = Date.now()
  const offer = await f.prepare()

  assert.ok(offer)
  assert.ok(offer.expiresAt >= beforeOffer + 30_000)
  assert.ok(offer.expiresAt <= Date.now() + 30_000)
  assert.deepEqual(f.marks, [])
  const connection = await f.connect(offer.offerId)

  assert.deepEqual(f.marks, ['media', 'answer'])
  assert.equal(connection.audio(Uint8Array.of(1, 1)), false)
  assert.equal(connection.frame(Uint8Array.of(1, 1)), false)
  connection.directAudio?.activate()
  connection.interrupt()
  await assert.rejects(f.connect(offer.offerId), { message: 'live_consent_revoked' })
  assert.equal(f.requests.filter((request) => request.url.endsWith('/session')).length, 1)
  f.control.now += 5000
  t.mock.timers.tick(5000)
  await latency()
  assert.deepEqual(f.marks, ['media', 'answer', 'activate', 'interrupt', 'renew'])
  connection.close()
  connection.close()
  assert.equal(f.requests.filter(({ method }) => method === 'DELETE').length, 1)
  assert.equal(f.marks.at(-1), 'close')
})

test('permission denial and superseded offer never reach negotiation', async () => {
  const f = fixture()
  const first = await f.prepare()
  const second = await f.prepare()

  assert.ok(first && second && first.offerId !== second.offerId)
  await assert.rejects(f.connect(first.offerId), { message: 'live_consent_revoked' })
  f.failure.value = 'mic'
  await assert.rejects(f.connect(second.offerId), { message: 'live_mic_permission_denied' })
  assert.ok(f.requests.every(({ url }) => !url.endsWith('/session')))
})

test('a provider negotiation failure closes the peer and never retries or activates', async () => {
  const f = fixture()
  const offer = (await f.prepare())!

  f.failure.value = 'negotiation'
  await assert.rejects(f.connect(offer.offerId), { message: 'openai_live_disconnected' })
  await assert.rejects(f.connect(offer.offerId), { message: 'live_consent_revoked' })
  assert.deepEqual(f.marks, ['media', 'close'])
  assert.equal(f.requests.filter(({ url }) => url.endsWith('/session')).length, 1)
})

test('account swap invalidates pending consent and late negotiation releases only the old call', async () => {
  const f = fixture()
  const stale = (await f.prepare())!

  f.auth.set('another-fixture-session', 'another-fixture')
  await assert.rejects(f.connect(stale.offerId), { message: 'live_consent_revoked' })
  assert.deepEqual(f.marks, [])
  f.auth.set('fixture-session', grant.userId)
  const fresh = (await f.prepare())!

  f.control.allowStart = false
  const pending = f.connect(fresh.offerId)

  await latency()
  f.auth.set('third-fixture-session', 'third-fixture')
  await assert.rejects(pending, { message: 'live_consent_revoked' })
  f.late.resolve(Response.json({ callId: 'call-fixture', sdp, expiresAt: 1 }))
  await latency()
  assert.deepEqual(f.marks, ['media', 'close'])
  assert.equal(f.requests.filter(({ method }) => method === 'DELETE').length, 1)
})

test('revocation and a hung renewal stop media with monotonic expiry, unrelated to server wall time', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const f = fixture()
  const first = (await f.prepare())!
  const active = await f.connect(first.offerId)

  active.directAudio?.activate()
  f.reply.active = false
  f.control.now += 5000
  t.mock.timers.tick(5000)
  await latency()
  assert.deepEqual(f.marks.slice(-2), ['close', 'consent_revoked'])

  f.reply.active = true
  f.control.hanging = true
  const second = (await f.prepare())!
  const stalled = await f.connect(second.offerId)

  stalled.directAudio?.activate()
  f.control.now += 5000
  t.mock.timers.tick(5000)
  await latency()
  f.control.now += 10_000
  t.mock.timers.tick(10_000)
  await latency()
  assert.deepEqual(f.marks.slice(-2), ['close', 'provider_disconnected'])
  f.renewal.resolve(Response.json({ active: true, expiresAt: 10 }))
  await latency()
  assert.deepEqual(f.marks.slice(-2), ['close', 'provider_disconnected'])
})

test('suspension destroys active media, invalidates the previous offer, and never starts on resume', async () => {
  const f = fixture()
  const offer = (await f.prepare())!
  const active = await f.connect(offer.offerId)

  active.directAudio?.activate()
  f.vault.invalidate(true)
  f.vault.invalidate(true)
  await assert.rejects(f.connect(offer.offerId), { message: 'live_consent_revoked' })
  assert.deepEqual(f.marks, ['media', 'answer', 'activate', 'destroy'])
  assert.equal(f.requests.filter(({ method }) => method === 'DELETE').length, 1)
})

test('the native Voice request works with Chromium routing active and no browser headers', async () => {
  const server = createServer((request, response) => {
    const noBrowserHeaders = !request.headers.origin && !request.headers['sec-fetch-site']
    const currentNotice = request.headers['x-mexerica-ai-consent-version'] === AI_CONSENT_VERSION

    response.statusCode = noBrowserHeaders && currentNotice ? 200 : 403
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify({ available: noBrowserHeaders }))
  })
  const originalFetch = globalThis.fetch
  const chromium = {
    fetch: async () => new Response(null, { status: 403 }),
  } as unknown as Net

  server.listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const address = server.address()

    assert.ok(address && typeof address === 'object')
    const auth = new AuthSession(`http://127.0.0.1:${address.port}`)

    auth.set('fixture-session', grant.userId)
    routeFetchThroughChromium(chromium)
    assert.equal(
      await voiceVaultApi({ auth: auth.context(), teamId: 'team-fixture' }).availability(),
      'available',
    )
  } finally {
    globalThis.fetch = originalFetch
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})
