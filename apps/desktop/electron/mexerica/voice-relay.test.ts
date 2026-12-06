import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const requests: { method: string; path: string; body?: unknown }[] = []
let reply: unknown = null
/** While set, the server has not answered the POST yet. */
let answer: Promise<void> | null = null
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
    voiceRequest: async (method: string, path: string, body?: unknown) => {
      requests.push({ method, path, body })
      if (answer) await answer

      return reply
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
