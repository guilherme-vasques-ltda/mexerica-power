import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import '../../test-fixtures/clock/long-timers-let-go.ts'

const requests: { method: string; path: string; body?: unknown }[] = []
let reply: unknown = null
/** While set, the server has not answered the POST yet. */
let answer: Promise<void> | null = null
/** Answers by `METHOD path`, ahead of `reply`; an Error is a failed request. */
let replies: Record<string, unknown> = {}
/** What each request was placed with: the pinned account and the signal that stops it. */
const placedWith: { account?: unknown; stop?: AbortSignal }[] = []
/** When set, a stopped request fails at once, as fetch does. */
let honourAbort = false
const dialed: { url: string; headers: Record<string, string> }[] = []

/** A server stand-in: what the call sends, and what the server says back. */
class FakeServer {
  binaryType = 'blob'
  readyState = 1
  sent: (string | Uint8Array)[] = []
  closed = false
  private listeners = new Map<string, ((event: { data?: unknown }) => void)[]>()

  addEventListener(type: string, listener: (event: { data?: unknown }) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }
  send(data: string | Uint8Array) {
    this.sent.push(data)
  }
  close() {
    this.closed = true
  }
  say(data: unknown) {
    const message =
      typeof data === 'string' || data instanceof ArrayBuffer ? data : JSON.stringify(data)

    for (const listener of this.listeners.get('message') ?? []) listener({ data: message })
  }
  drop() {
    for (const listener of this.listeners.get('close') ?? []) listener({})
  }
  texts() {
    return this.sent.filter((data) => typeof data === 'string').map((data) => JSON.parse(data))
  }
}
let server = new FakeServer()

mock.module('./voice.ts', {
  namedExports: {
    voiceRequest: async (
      method: string,
      path: string,
      body?: unknown,
      _expect?: number,
      options: { account?: unknown; stop?: AbortSignal } = {},
    ) => {
      requests.push({ method, path, body })
      placedWith.push(options)
      const { stop } = options

      if (answer)
        await Promise.race([
          answer,
          new Promise((_resolve, reject) => {
            if (honourAbort)
              stop?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
          }),
        ])
      const named = replies[`${method} ${path}`]
      const answered = named === undefined ? reply : named

      if (answered instanceof Error) throw answered

      return answered
    },
  },
})
mock.module('../account-request.ts', {
  namedExports: {
    signedIn: async () => ({ token: 'session-token', api: 'https://api.test' }),
    accountSignal: () => new AbortController().signal,
    stillCurrent: () => undefined,
  },
})
mock.module('../backend-socket.ts', {
  namedExports: {
    dialBackend: (url: string, headers: Record<string, string>) => {
      dialed.push({ url, headers })

      return server
    },
  },
})

const { RelaySocket, relayChannels } = await import('./voice-relay.ts')

const TERMS_PATH = '/mexerica-voice/relay/gemini-terms'
const TERMS = `GET ${TERMS_PATH}`

function call() {
  const events: unknown[] = []
  const fake = new FakeServer()
  const socket = new RelaySocket(fake, (event) => events.push(event))

  return { events, fake, socket }
}

test('the window sees ready and phases, and each audio frame with the number before it', () => {
  const { events, fake } = call()

  assert.equal(fake.binaryType, 'arraybuffer')
  fake.say({ type: 'phase', name: 'connecting' })
  fake.say({
    type: 'ready',
    protocol: 1,
    audio: 'pcm16-24k',
    limits: { maxCallSeconds: 1800, silenceSeconds: 60 },
  })
  fake.say({ type: 'phase', name: 'live' })
  fake.say({ type: 'audio', seq: 1 })
  fake.say(new Uint8Array([1, 0, 2, 0]).buffer)
  // A frame without its number is not the Bot's voice.
  fake.say(new Uint8Array([9, 9]).buffer)
  assert.deepEqual(events, [
    { type: 'phase', name: 'connecting' },
    { type: 'ready', maxCallSeconds: 1800, silenceSeconds: 60 },
    { type: 'phase', name: 'live' },
    { type: 'audio', seq: 1, pcm: new Uint8Array([1, 0, 2, 0]) },
  ])
})

test('ping is answered with its own number and never reaches the window', () => {
  const { events, fake } = call()

  fake.say({ type: 'ping', n: 3 })
  assert.deepEqual(fake.texts(), [{ type: 'pong', n: 3 }])
  assert.deepEqual(events, [])
})

test('flush, a card, a warning and the end pass through; the end closes the socket', () => {
  const { events, fake, socket } = call()

  fake.say({ type: 'flush', seq: 4 })
  fake.say({ type: 'card', id: 'card-1', canAllowByVoice: false })
  fake.say({ type: 'ending', reason: 'silence', inSeconds: 10 })
  fake.say({ type: 'ending_cancelled', reason: 'silence' })
  fake.say({ type: 'ended', reason: 'goodbye' })
  fake.drop()
  socket.send({ type: 'mute', on: true })
  assert.deepEqual(events, [
    { type: 'flush', seq: 4 },
    { type: 'card', id: 'card-1', canAllowByVoice: false },
    { type: 'ending', reason: 'silence', inSeconds: 10 },
    { type: 'ending_cancelled' },
    { type: 'ended', reason: 'goodbye' },
  ])
  assert.equal(fake.closed, true)
  assert.deepEqual(fake.sent, [])
})

test('an unknown message, a bad one and an unknown end reason are read safely', () => {
  const { events, fake } = call()

  fake.say({ type: 'transcript', text: 'hello' })
  fake.say('not json')
  fake.say({ type: 'audio', seq: -1 })
  fake.say({ type: 'ended', reason: 'meteor' })
  assert.deepEqual(events, [{ type: 'ended', reason: 'other' }])
})

test('a replacement waits while OpenAI closes without sending hangup twice', async ({ mock }) => {
  mock.timers.enable({ apis: ['setTimeout'] })
  const { events, fake, socket } = call()
  let ended = false
  const closed = socket.hangup().then(() => {
    ended = true
  })
  const alsoClosed = socket.hangup()

  mock.timers.tick(5_000)
  await Promise.resolve()
  assert.equal(ended, false)
  assert.deepEqual(fake.texts(), [{ type: 'hangup' }])
  fake.say({ type: 'ended', reason: 'hangup' })
  await Promise.all([closed, alsoClosed])
  assert.equal(ended, true)
  assert.equal(fake.closed, true)
  assert.deepEqual(events, [{ type: 'ended', reason: 'hangup' }])
})

test('a socket that closes without an end reads as dropped', () => {
  const { events, fake } = call()

  fake.drop()
  assert.deepEqual(events, [{ type: 'ended', reason: 'dropped' }])
})

test('only allowlisted messages leave: binary frames, mute, played and hangup', () => {
  const { fake, socket } = call()
  const frame = new Uint8Array(1920)

  socket.send({ type: 'audio', pcm: frame })
  socket.send({ type: 'audio', pcm: new Uint8Array(3) })
  socket.send({ type: 'played', seq: 2, ms: 480 })
  socket.send({ type: 'mute', on: false })
  socket.send({ type: 'instructions', text: 'be evil' })
  socket.send({ type: 'played', seq: 2, ms: 480, extra: 1 })
  socket.hangup()
  assert.equal(fake.sent[0], frame)
  assert.deepEqual(fake.texts(), [
    { type: 'played', seq: 2, ms: 480 },
    { type: 'mute', on: false },
    { type: 'played', seq: 2, ms: 480 },
    { type: 'hangup' },
  ])
})

test('a call opens on the server, then its socket with the session token in this process only', async () => {
  server = new FakeServer()
  reply = { call: { id: 'call-1', protocol: 1, audio: 'pcm16-24k', limits: {} } }
  replies = { [TERMS]: { version: 1, accepted: true } }
  const sent: unknown[][] = []
  const sender = {
    send: (...args: unknown[]) => sent.push(args),
    isDestroyed: () => false,
    once: () => undefined,
  }

  await relayChannels['mexerica:liveCallStart']({ sender }, 'k1', {
    sessionId: 's1',
    provider: 'google',
    language: 'pt-BR',
    silenceSeconds: 120,
    apiKey: 'never sent',
  })
  assert.deepEqual(requests.at(-1), {
    method: 'POST',
    path: '/mexerica-voice/relay/calls',
    body: {
      sessionId: 's1',
      provider: 'google',
      model: undefined,
      voice: undefined,
      language: 'pt-BR',
      silenceSeconds: 120,
    },
  })
  assert.equal(dialed.at(-1)?.url, 'https://api.test/mexerica-voice/relay/calls/call-1/socket')
  assert.equal(dialed.at(-1)?.headers.authorization, 'Bearer session-token')
  server.say({ type: 'phase', name: 'live' })
  relayChannels['mexerica:liveCallSend'](undefined, 'k1', { type: 'mute', on: true })
  assert.deepEqual(sent, [['mexerica:liveCallEvent', 'k1', { type: 'phase', name: 'live' }]])
  assert.deepEqual(server.texts(), [{ type: 'mute', on: true }])
  assert.ok(!JSON.stringify(sent).includes('session-token'))
  // The terms were read first, as the same account on the same server as the call.
  assert.deepEqual(requests.at(-2), { method: 'GET', path: TERMS_PATH, body: undefined })
  assert.ok(placedWith.at(-1)?.account)
  assert.equal(placedWith.at(-2)?.account, placedWith.at(-1)?.account)
  replies = {}
})

test('a team call keeps the same team on the reservation and socket, outside the body', async () => {
  server = new FakeServer()
  reply = { call: { id: 'team-call', protocol: 1, audio: 'pcm16-24k', limits: {} } }
  const sender = { send: () => undefined, isDestroyed: () => false, once: () => undefined }

  await relayChannels['mexerica:liveCallStart']({ sender }, 'team-call', {
    sessionId: 's1',
    teamId: 'team&other=1',
    provider: 'openai',
    language: 'pt-BR',
    useBotSettings: true,
  })
  assert.equal(requests.at(-1)?.path, '/mexerica-voice/relay/calls?teamId=team%26other%3D1')
  assert.equal(Object.hasOwn(requests.at(-1)?.body as object, 'teamId'), false)
  assert.equal((requests.at(-1)?.body as { useBotSettings?: boolean }).useBotSettings, true)
  assert.equal(
    dialed.at(-1)?.url,
    'https://api.test/mexerica-voice/relay/calls/team-call/socket?teamId=team%26other%3D1',
  )
  server.drop()
})

test('a server speaking another protocol is not called: the app asks to be updated', async () => {
  reply = { call: { id: 'call-2', protocol: 2, audio: 'pcm16-24k' } }
  const sender = { send: () => undefined, isDestroyed: () => false, once: () => undefined }

  await assert.rejects(
    relayChannels['mexerica:liveCallStart']({ sender }, 'k2', {
      sessionId: 's1',
      provider: 'openai',
      language: 'en',
    }),
    /voice_relay_upgrade/u,
  )
})

test('Google terms are read and accepted at the version the server announced', async () => {
  reply = { version: 1, accepted: false }
  assert.deepEqual(await relayChannels['mexerica:geminiTerms'](), { version: 1, accepted: false })
  assert.deepEqual(requests.at(-1), {
    method: 'GET',
    path: '/mexerica-voice/relay/gemini-terms',
    body: undefined,
  })
  reply = { version: 1, accepted: true }
  await relayChannels['mexerica:acceptGeminiTerms'](undefined, 1)
  assert.deepEqual(requests.at(-1), {
    method: 'PUT',
    path: '/mexerica-voice/relay/gemini-terms',
    body: { version: 1 },
  })
})

test('terms newer than the text this app shows are never accepted from here', async () => {
  const before = requests.length

  await assert.rejects(
    relayChannels['mexerica:acceptGeminiTerms'](undefined, 2),
    /voice_relay_upgrade/u,
  )
  assert.equal(requests.length, before)
})

/** A call placed while the POST is still out, and the hand that lets the server answer. */
function slowCall(key: string) {
  let release = () => {}
  let destroyed = () => {}
  const sent: unknown[] = []

  answer = new Promise((resolve) => {
    release = () => resolve()
  })
  reply = { call: { id: 'call-9', protocol: 1, audio: 'pcm16-24k' } }
  server = new FakeServer()
  const sender = {
    send: (...args: unknown[]) => sent.push(args),
    isDestroyed: () => false,
    once: (_event: 'destroyed', listener: () => void) => {
      destroyed = listener
    },
  }
  const placed = relayChannels['mexerica:liveCallStart']({ sender }, key, {
    sessionId: 's1',
    provider: 'openai',
    language: 'en',
  })

  return {
    placed,
    sent,
    destroy: () => destroyed(),
    answered: async () => {
      answer = null
      release()
      await placed
    },
  }
}

test('hanging up while the call is placed closes its socket once dialed, leaving nothing open', async () => {
  const slow = slowCall('k-slow')

  await new Promise((resolve) => setImmediate(resolve))
  relayChannels['mexerica:liveCallHangup'](undefined, 'k-slow')
  await slow.answered()
  assert.deepEqual(server.texts(), [{ type: 'hangup' }])
  assert.equal(server.closed, true)
  relayChannels['mexerica:liveCallSend'](undefined, 'k-slow', { type: 'mute', on: true })
  assert.deepEqual(server.texts(), [{ type: 'hangup' }])
  assert.deepEqual(slow.sent, [])
})

test('a window closed while the call is placed closes its socket once dialed', async () => {
  const slow = slowCall('k-gone')

  await new Promise((resolve) => setImmediate(resolve))
  slow.destroy()
  await slow.answered()
  assert.deepEqual(server.texts(), [{ type: 'hangup' }])
  assert.equal(server.closed, true)
  relayChannels['mexerica:liveCallSend'](undefined, 'k-gone', { type: 'mute', on: true })
  assert.deepEqual(server.texts(), [{ type: 'hangup' }])
})

test('mute goes out at most 5 times a second; the rest is dropped', () => {
  const { fake, socket } = call()

  for (let i = 0; i < 8; i++) socket.send({ type: 'mute', on: i % 2 === 0 }, 1000 + i)
  assert.equal(fake.texts().length, 5)
  socket.send({ type: 'mute', on: true }, 2001)
  assert.equal(fake.texts().length, 6)
})

/** A Gemini call placed with the given answer to the terms; what went out, and how it ended. */
async function geminiCall(terms: unknown) {
  server = new FakeServer()
  reply = { call: { id: 'call-g', protocol: 1, audio: 'pcm16-24k' } }
  replies = { [TERMS]: terms }
  const before = requests.length
  const dials = dialed.length
  const sender = { send: () => undefined, isDestroyed: () => false, once: () => undefined }
  const outcome = await relayChannels['mexerica:liveCallStart']({ sender }, 'k-g', {
    sessionId: 's1',
    provider: 'google',
    language: 'en',
  }).then(
    () => 'placed',
    (error: unknown) => String(error),
  )
  const paths = requests.slice(before).map((request) => `${request.method} ${request.path}`)

  replies = {}

  return { outcome, paths, dialed: dialed.length - dials }
}

test('a Gemini call with the terms accepted goes to the server', async () => {
  const call = await geminiCall({ version: 1, accepted: true })

  assert.equal(call.outcome, 'placed')
  assert.deepEqual(call.paths, [TERMS, 'POST /mexerica-voice/relay/calls'])
  assert.equal(call.dialed, 1)
})

test('a Gemini call without the terms accepted is never asked of the server', async () => {
  const call = await geminiCall({ version: 1, accepted: false })

  assert.match(call.outcome, /voice_gemini_terms_required/u)
  assert.deepEqual(call.paths, [TERMS])
  assert.equal(call.dialed, 0)
})

test('any failure reading the terms stops a Gemini call before the server is asked', async () => {
  const failures: [unknown, RegExp][] = [
    [new Error('voice_offline'), /voice_offline/u],
    [new Error('voice_unreachable 500'), /voice_unreachable/u],
    [null, /voice_unreachable/u],
    ['<html>', /voice_unreachable/u],
    [{ version: 1 }, /voice_gemini_terms_required/u],
    [{ version: 1, accepted: 'yes' }, /voice_gemini_terms_required/u],
    [{ accepted: true }, /voice_unreachable/u],
    [{ version: 2, accepted: true }, /voice_relay_upgrade/u],
  ]

  for (const [terms, expected] of failures) {
    const call = await geminiCall(terms)

    assert.match(call.outcome, expected, JSON.stringify(terms))
    assert.deepEqual(call.paths, [TERMS], JSON.stringify(terms))
    assert.equal(call.dialed, 0)
  }
})

test('an OpenAI call does not read the Gemini terms', async () => {
  server = new FakeServer()
  reply = { call: { id: 'call-o', protocol: 1, audio: 'pcm16-24k' } }
  const before = requests.length
  const sender = { send: () => undefined, isDestroyed: () => false, once: () => undefined }

  await relayChannels['mexerica:liveCallStart']({ sender }, 'k-o', {
    sessionId: 's1',
    provider: 'openai',
    language: 'en',
  })
  assert.deepEqual(
    requests.slice(before).map((request) => request.path),
    ['/mexerica-voice/relay/calls'],
  )
})

test('hanging up stops the request out, and nothing is dialed', async () => {
  honourAbort = true
  const slow = slowCall('k-abort')
  const dials = dialed.length

  await new Promise((resolve) => setImmediate(resolve))
  const stop = placedWith.at(-1)?.stop

  assert.equal(stop?.aborted, false)
  relayChannels['mexerica:liveCallHangup'](undefined, 'k-abort')
  assert.equal(stop?.aborted, true)
  await slow.placed
  answer = null
  honourAbort = false
  assert.equal(dialed.length, dials)
})

test('a window closed while the terms are read stops that request too', async () => {
  honourAbort = true
  answer = new Promise(() => undefined)
  replies = { [TERMS]: { version: 1, accepted: true } }
  let destroyed = () => {}
  const before = requests.length
  const sender = {
    send: () => undefined,
    isDestroyed: () => false,
    once: (_event: 'destroyed', listener: () => void) => {
      destroyed = listener
    },
  }
  const placed = relayChannels['mexerica:liveCallStart']({ sender }, 'k-gone-g', {
    sessionId: 's1',
    provider: 'google',
    language: 'en',
  })

  await new Promise((resolve) => setImmediate(resolve))
  destroyed()
  assert.equal(placedWith.at(-1)?.stop?.aborted, true)
  await placed
  answer = null
  honourAbort = false
  replies = {}
  assert.deepEqual(
    requests.slice(before).map((request) => `${request.method} ${request.path}`),
    [TERMS],
  )
})

test('the choice to let Gemini calls reach the Bot is read and answered at the version this app shows', async () => {
  reply = { version: 1, decided: false, allowed: false }
  assert.deepEqual(await relayChannels['mexerica:geminiBot'](), {
    version: 1,
    decided: false,
    allowed: false,
  })
  assert.deepEqual(requests.at(-1), {
    method: 'GET',
    path: '/mexerica-voice/relay/gemini-bot',
    body: undefined,
  })
  reply = { version: 1, decided: true, allowed: true }
  assert.deepEqual(await relayChannels['mexerica:chooseGeminiBot'](undefined, 1, true), {
    version: 1,
    decided: true,
    allowed: true,
  })
  assert.deepEqual(requests.at(-1), {
    method: 'PUT',
    path: '/mexerica-voice/relay/gemini-bot',
    body: { version: 1, allowed: true },
  })
  reply = { version: 1, decided: true, allowed: false }
  await relayChannels['mexerica:chooseGeminiBot'](undefined, 1, false)
  assert.deepEqual(requests.at(-1)?.body, { version: 1, allowed: false })
})

test('a choice this app cannot show, or an answer that is not a plain yes or no, is never sent', async () => {
  const before = requests.length

  await assert.rejects(
    relayChannels['mexerica:chooseGeminiBot'](undefined, 2, true),
    /voice_relay_upgrade/u,
  )
  await assert.rejects(
    relayChannels['mexerica:chooseGeminiBot'](undefined, 1, 'yes'),
    /voice_relay_upgrade/u,
  )
  assert.equal(requests.length, before)
})
