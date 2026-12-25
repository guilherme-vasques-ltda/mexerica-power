// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { LiveConfig } from '../../../../../../packages/skyberga/src/v1.4.ts'
import { connectGemini, geminiClientToken, GEMINI_RESUME_TRIES } from './gemini-live.ts'
import type { Events, Socket } from './live-transport.ts'

class FakeSocket extends EventTarget {
  readonly sent: Record<string, unknown>[] = []
  readyState = 1
  bufferedAmount = 0
  binaryType = 'arraybuffer'
  readonly accept: boolean
  constructor(accept: boolean) {
    super()
    this.accept = accept
    queueMicrotask(() => this.dispatchEvent(new Event('open')))
  }
  send(data: string) {
    const message = JSON.parse(data) as Record<string, unknown>

    this.sent.push(message)
    if (message.setup) {
      if (this.accept) this.receive({ setupComplete: {} })
      else queueMicrotask(() => this.drop())
    }
  }
  receive(data: object) {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(data) }))
  }
  drop() {
    this.readyState = 3
    this.dispatchEvent(new Event('close'))
  }
  close() {
    this.readyState = 3
  }
}

const config: LiveConfig = {
  provider: 'gemini_live',
  credentialSource: 'byok',
  voiceEnabled: true,
  videoEnabled: true,
  maxFps: 1,
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 5))

function harness(accept: (index: number) => boolean = () => true) {
  const sockets: FakeSocket[] = []
  const seen: string[] = []
  const events: Events = {
    audio: () => seen.push('audio'),
    voice: () => seen.push('voice'),
    done: () => seen.push('done'),
    disconnected: () => seen.push('disconnected'),
    tool: async () => ({ ok: false, reason: 'failed' }) as const,
  }
  const factory = (url: string) => {
    assert.equal(new URL(url).searchParams.get('access_token'), 'auth_tokens/one')
    const socket = new FakeSocket(accept(sockets.length))

    sockets.push(socket)

    return socket as unknown as Socket
  }

  return { sockets, seen, events, factory }
}
const setupOf = (socket: FakeSocket) => socket.sent[0]?.setup as Record<string, unknown>

test('Gemini Live asks for the stable model, compression and resumption from the first setup', async () => {
  const { sockets, events, factory } = harness()
  const live = await connectGemini(
    config,
    'auth_tokens/one',
    new AbortController().signal,
    events,
    factory,
  )
  const setup = setupOf(sockets[0]!)

  assert.equal(setup.model, 'models/gemini-live-1')
  assert.deepEqual(setup.contextWindowCompression, { slidingWindow: {} })
  assert.deepEqual(setup.sessionResumption, {})
  live.close()
})

test('a GoAway resumes the same session with the last handle and the same token', async () => {
  const { sockets, seen, events, factory } = harness()
  const live = await connectGemini(
    config,
    'auth_tokens/one',
    new AbortController().signal,
    events,
    factory,
  )

  sockets[0]!.receive({ sessionResumptionUpdate: { resumable: true, newHandle: 'h-1' } })
  sockets[0]!.receive({ sessionResumptionUpdate: { resumable: false, newHandle: 'h-skip' } })
  sockets[0]!.receive({ goAway: { timeLeft: '30s' } })
  await tick()

  assert.equal(sockets.length, 2)
  assert.equal(sockets[0]!.readyState, 3)
  assert.deepEqual(setupOf(sockets[1]!).sessionResumption, { handle: 'h-1' })
  assert.ok(!seen.includes('disconnected'))
  assert.ok(live.audio(Uint8Array.of(1, 0)))
  assert.match(JSON.stringify(sockets[1]!.sent.at(-1)), /audio\/pcm;rate=16000/)
  live.close()
})

test('a dropped connection resumes too, and stopping closes the new connection', async () => {
  const { sockets, seen, events, factory } = harness()
  const live = await connectGemini(
    config,
    'auth_tokens/one',
    new AbortController().signal,
    events,
    factory,
  )

  sockets[0]!.receive({ sessionResumptionUpdate: { resumable: true, newHandle: 'h-2' } })
  sockets[0]!.drop()
  await tick()
  assert.equal(sockets.length, 2)
  assert.deepEqual(setupOf(sockets[1]!).sessionResumption, { handle: 'h-2' })
  assert.ok(!seen.includes('disconnected'))
  live.close()
  assert.equal(sockets[1]!.readyState, 3)
})

test('after a pause a new connection takes up the conversation it is given', async () => {
  const { sockets, events, factory } = harness()
  const kept: (string | null)[] = []
  const live = await connectGemini(
    config,
    'auth_tokens/one',
    new AbortController().signal,
    { ...events, previous: 'h-old', remember: (handle) => kept.push(handle) },
    factory,
  )

  assert.equal(sockets.length, 1)
  assert.deepEqual(setupOf(sockets[0]!).sessionResumption, { handle: 'h-old' })
  sockets[0]!.receive({ sessionResumptionUpdate: { resumable: true, newHandle: 'h-new' } })
  assert.deepEqual(kept, ['h-new'])
  live.close()
})

test('a conversation the provider no longer takes gives way to a new one, once', async () => {
  const kept: (string | null)[] = []
  const old = harness((index) => index > 0)
  const signal = new AbortController().signal
  const remember = (handle: string | null) => kept.push(handle)
  const live = await connectGemini(
    config,
    'auth_tokens/one',
    signal,
    { ...old.events, previous: 'h-old', remember },
    old.factory,
  )

  assert.deepEqual(
    old.sockets.map((socket) => setupOf(socket).sessionResumption),
    [{ handle: 'h-old' }, {}],
  )
  assert.deepEqual(kept, [null])
  assert.ok(!old.seen.includes('disconnected'))
  live.close()

  const down = harness(() => false)

  await assert.rejects(
    connectGemini(
      config,
      'auth_tokens/one',
      signal,
      { ...down.events, previous: 'h' },
      down.factory,
    ),
  )
  assert.equal(down.sockets.length, 2)
})

test('without a handle a drop stops Live as before', async () => {
  const { sockets, seen, events, factory } = harness()

  await connectGemini(config, 'auth_tokens/one', new AbortController().signal, events, factory)
  sockets[0]!.drop()
  await tick()
  assert.equal(sockets.length, 1)
  assert.ok(seen.includes('disconnected'))
})

test('Live stops after the resume tries run out, never looping', async () => {
  const { sockets, seen, events, factory } = harness((index) => index === 0)

  await connectGemini(config, 'auth_tokens/one', new AbortController().signal, events, factory)
  sockets[0]!.receive({ sessionResumptionUpdate: { resumable: true, newHandle: 'h-3' } })
  sockets[0]!.drop()
  for (let i = 0; i < 20 && !seen.includes('disconnected'); i++) await tick()
  assert.equal(sockets.length, 1 + GEMINI_RESUME_TRIES)
  assert.deepEqual(
    seen.filter((event) => event === 'disconnected'),
    ['disconnected'],
  )
})

test('stopping Live never resumes', async () => {
  const { sockets, seen, events, factory } = harness()
  const abort = new AbortController()

  await connectGemini(config, 'auth_tokens/one', abort.signal, events, factory)
  sockets[0]!.receive({ sessionResumptionUpdate: { resumable: true, newHandle: 'h-4' } })
  abort.abort()
  sockets[0]!.drop()
  await tick()
  assert.equal(sockets.length, 1)
  assert.ok(!seen.includes('disconnected'))
})

test('the BYOK token is minted for two hours, enough to resume within a capped session', async () => {
  let body: Record<string, unknown> = {}
  const before = Date.now()

  await geminiClientToken('key', new AbortController().signal, async (_url, init) => {
    body = JSON.parse(String(init?.body)) as Record<string, unknown>

    return Response.json({ name: 'auth_tokens/one' })
  })
  const setup = body.bidiGenerateContentSetup as Record<string, unknown>

  assert.equal(setup.model, 'models/gemini-live-1')
  assert.deepEqual(setup.sessionResumption, {})
  assert.ok(Date.parse(String(body.expireTime)) - before >= 2 * 60 * 60_000 - 1000)
})

test('a tool result reaches the model with the reason it was refused, and the model is told to act before it talks', async () => {
  const { sockets, events, factory } = harness()
  const live = await connectGemini(
    config,
    'auth_tokens/one',
    new AbortController().signal,
    events,
    factory,
  )
  const instruction = JSON.stringify(setupOf(sockets[0]!).systemInstruction)

  assert.match(instruction, /call the function first, without announcing it/)
  assert.doesNotMatch(instruction, /what you are about to do/)
  assert.match(instruction, /ok: true/)
  assert.match(instruction, /actions_disabled/)
  sockets[0]!.receive({
    toolCall: {
      functionCalls: [{ id: 'c1', name: 'act', args: { role: 'AXButton', label: 'Save' } }],
    },
  })
  await tick()
  assert.deepEqual(sockets[0]!.sent.at(-1), {
    toolResponse: {
      functionResponses: [{ id: 'c1', name: 'act', response: { ok: false, reason: 'failed' } }],
    },
  })
  live.close()
})
