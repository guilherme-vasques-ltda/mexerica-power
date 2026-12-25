import { afterEach, expect, test } from 'bun:test'

import { keyInDoubt } from '../../provider-socket'

import { startGeminiLive } from './gemini-live'
import { geminiCloseError } from './gemini-live-messages'

import type { UpstreamEvent } from './types'
import type { ServerWebSocket } from 'bun'

const KEY = 'AIzaSyFAKE-test-key-0123456789abcdefghij'

type Peer = { ws: ServerWebSocket<{ url: string; key: string | null }>; received: unknown[] }

type Fake = {
  url: string
  peers: Peer[]
  requests: { url: string; key: string | null }[]
  /** Answers each `setup`; the default confirms it. */
  onSetup: (peer: Peer, setup: Record<string, unknown>) => void
  stop: () => void
}

const servers: Fake[] = []

afterEach(() => {
  for (const server of servers.splice(0)) server.stop()
})

function fakeGemini(): Fake {
  const fake: Fake = {
    url: '',
    peers: [],
    requests: [],
    onSetup: (peer) => peer.ws.send(JSON.stringify({ setupComplete: {} })),
    stop: () => {
      // set once the server listens
    },
  }
  const server = Bun.serve<{ url: string; key: string | null }>({
    port: 0,
    fetch(request, srv) {
      const data = { url: request.url, key: request.headers.get('x-goog-api-key') }

      fake.requests.push(data)
      if (srv.upgrade(request, { data })) return

      return new Response('no', { status: 400 })
    },
    websocket: {
      open(ws) {
        fake.peers.push({ ws, received: [] })
      },
      message(ws, raw) {
        const peer = fake.peers.find((entry) => entry.ws === ws)

        if (!peer) return
        const message = JSON.parse(String(raw)) as { setup?: Record<string, unknown> }

        peer.received.push(message)
        if (message.setup) fake.onSetup(peer, message.setup)
      },
    },
  })

  fake.url = `ws://localhost:${String(server.port)}/ws/BidiGenerateContent`
  fake.stop = () => {
    void server.stop(true)
  }
  servers.push(fake)

  return fake
}

const until = async (check: () => boolean, ms = 2_000) => {
  const start = Date.now()

  while (!check()) {
    if (Date.now() - start > ms) throw new Error('timed out')
    await Bun.sleep(5)
  }
}

async function started(
  fake: Fake,
  extra: { inputRate?: number; signal?: AbortSignal; timeoutMs?: number; functions?: boolean } = {},
) {
  const events: UpstreamEvent[] = []
  const upstream = await startGeminiLive({
    key: KEY,
    model: 'gemini-4-live',
    voice: 'Zephyr',
    languageCode: 'pt-BR',
    url: fake.url,
    timeoutMs: 1_000,
    onEvent: (event) => events.push(event),
    ...extra,
  })

  return { upstream, events }
}

const send = (peer: Peer | undefined, message: unknown) => peer?.ws.send(JSON.stringify(message))

test('opens with the key only in the header and sends the full setup', async () => {
  const fake = fakeGemini()
  const { upstream } = await started(fake)

  expect(fake.requests).toHaveLength(1)
  expect(fake.requests[0]?.key).toBe(KEY)
  expect(fake.requests[0]?.url).not.toContain(KEY)
  expect(fake.requests[0]?.url).not.toContain('key=')
  expect(fake.peers[0]?.received[0]).toEqual({
    setup: {
      model: 'models/gemini-4-live',
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } },
          languageCode: 'pt-BR',
        },
      },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      contextWindowCompression: { slidingWindow: {} },
    },
  })
  expect(upstream.sendAudio(new TextEncoder().encode('mic'))).toBe(true)
  await until(() => (fake.peers[0]?.received.length ?? 0) > 1)
  expect(fake.peers[0]?.received[1]).toEqual({
    realtimeInput: {
      audio: { data: Buffer.from('mic').toString('base64'), mimeType: 'audio/pcm;rate=16000' },
    },
  })
  expect(JSON.stringify(fake.peers[0]?.received[0])).not.toContain('sessionResumption')
  upstream.close()
})

test('labels the input with the rate it was opened with', async () => {
  const fake = fakeGemini()
  const { upstream } = await started(fake, { inputRate: 24_000 })

  upstream.sendAudio(new Uint8Array([1, 2]))
  await until(() => (fake.peers[0]?.received.length ?? 0) > 1)
  expect(JSON.stringify(fake.peers[0]?.received[1])).toContain('audio/pcm;rate=24000')
  upstream.close()
})

test('a refused key ends the opening without ever trying the key in the URL', async () => {
  const fake = fakeGemini()

  fake.onSetup = (peer) => peer.ws.close(1008, `API key not valid: ${KEY}`)
  let error: unknown

  try {
    await started(fake)
  } catch (caught) {
    error = caught
  }
  expect(keyInDoubt(error)).toBe(true)
  expect(JSON.stringify(error)).not.toContain(KEY)
  expect((error as Error).message).not.toContain(KEY)
  await Bun.sleep(50)
  expect(fake.requests).toHaveLength(1)
  expect(fake.requests.every((request) => !request.url.includes(KEY))).toBe(true)
})

test('passes audio, transcripts, turn end, usage and interruption on as neutral events', async () => {
  const fake = fakeGemini()
  const { upstream, events } = await started(fake)
  const peer = fake.peers[0]

  send(peer, {
    serverContent: {
      modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: 'AAE=' } }] },
      inputTranscription: { text: 'oi' },
      outputTranscription: { text: 'olá' },
    },
  })
  send(peer, { serverContent: { interrupted: true } })
  send(peer, { serverContent: { turnComplete: true }, usageMetadata: { totalTokenCount: 42 } })
  await until(() => events.length >= 6)
  expect(events).toEqual([
    { type: 'audio', pcm: new Uint8Array([0, 1]) },
    { type: 'transcript', speaker: 'person', text: 'oi' },
    { type: 'transcript', speaker: 'operator', text: 'olá' },
    { type: 'interrupted' },
    { type: 'turn_end' },
    { type: 'usage', totalTokens: 42 },
  ])
  upstream.close()
  expect(events.at(-1)).toEqual({ type: 'closed', reason: 'client' })
})

test('a secret in a transcript is redacted before it reaches the relay', async () => {
  const fake = fakeGemini()
  const { upstream, events } = await started(fake)

  send(fake.peers[0], { serverContent: { outputTranscription: { text: `a chave é ${KEY}` } } })
  await until(() => events.length >= 1)
  expect(JSON.stringify(events)).not.toContain(KEY)
  upstream.close()
})

test('goAway warns the call, then ends it as expired when the time is up, never reconnecting', async () => {
  const fake = fakeGemini()
  const { upstream, events } = await started(fake)

  send(fake.peers[0], { goAway: { timeLeft: '1s' } })
  await until(() => events.some((event) => event.type === 'going'))
  expect(events.find((event) => event.type === 'going')).toEqual({ type: 'going', inSeconds: 1 })
  expect(events.some((event) => event.type === 'closed')).toBe(false)
  await until(() => events.some((event) => event.type === 'closed'))
  expect(events.at(-1)).toEqual({ type: 'closed', reason: 'expired' })
  expect(events.some((event) => event.type === 'error')).toBe(false)
  await Bun.sleep(50)
  expect(fake.requests).toHaveLength(1)
  expect(upstream.sendAudio(new Uint8Array([1]))).toBe(false)
})

test('the provider closing after its goAway is the expired connection, not a failure', async () => {
  const fake = fakeGemini()
  const { events } = await started(fake)

  send(fake.peers[0], { goAway: { timeLeft: '30s' } })
  await until(() => events.some((event) => event.type === 'going'))
  fake.peers[0]?.ws.close(1000, 'bye')
  await until(() => events.some((event) => event.type === 'closed'))
  expect(events.at(-1)).toEqual({ type: 'closed', reason: 'expired' })
  expect(events.some((event) => event.type === 'error')).toBe(false)
})

test('a dropped connection ends the call without reconnecting', async () => {
  const fake = fakeGemini()
  const { events } = await started(fake)

  fake.peers[0]?.ws.close(1011, 'Internal error')
  await until(() => events.some((event) => event.type === 'closed'))
  expect(events.at(-1)).toEqual({ type: 'closed', reason: 'provider' })
  await Bun.sleep(50)
  expect(fake.requests).toHaveLength(1)
})

test('a provider error mid-call ends it with a code and never the key', async () => {
  const fake = fakeGemini()
  const { upstream, events } = await started(fake)

  fake.peers[0]?.ws.close(1011, `You exceeded your current quota for ${KEY}`)
  await until(() => events.some((event) => event.type === 'closed'))
  expect(events.at(-1)).toEqual({ type: 'closed', reason: 'provider' })
  const error = events.find((event) => event.type === 'error')

  expect(error).toMatchObject({ error: { code: 'voice_provider_limited', status: 429 } })
  expect(JSON.stringify(events)).not.toContain(KEY)
  expect((error as { error: Error }).error.message).not.toContain(KEY)
  expect(upstream.sendAudio(new Uint8Array([1]))).toBe(false)
})

test('a model or voice outside the live catalog is refused before the provider is asked', async () => {
  const fake = fakeGemini()
  const refusal = async (choice: { model: string; voice: string }) => {
    try {
      await startGeminiLive({
        key: KEY,
        url: fake.url,
        onEvent: () => {
          // no events before it opens
        },
        ...choice,
      })
    } catch (error) {
      return (error as { code?: string }).code
    }

    return 'opened'
  }

  expect(await refusal({ model: 'gemini-3.1-flash-live-preview', voice: 'Zephyr' })).toBe(
    'voice_model_unavailable',
  )
  expect(await refusal({ model: 'gemini-4-live', voice: 'marin' })).toBe('voice_voice_unavailable')
  expect(fake.requests).toHaveLength(0)
})

test('close codes map to our errors without passing the reason on', () => {
  expect(geminiCloseError(1011, 'models/x is not found for API version v1beta').code).toBe(
    'voice_model_unavailable',
  )
  expect(keyInDoubt(geminiCloseError(1008, 'whatever'))).toBe(true)
  expect(geminiCloseError(1011, 'Internal error').code).toBe('voice_provider_unreachable')
})

test('a provider socket that stops draining drops frames and ends the call', async () => {
  const listeners = new Map<string, ((event: { data?: unknown }) => void)[]>()
  const fire = (type: string, data?: unknown) => {
    for (const listener of listeners.get(type) ?? []) listener({ data })
  }
  const socket = {
    bufferedAmount: 0,
    send: (data: string) => {
      if (data.includes('"setup"')) queueMicrotask(() => fire('message', '{"setupComplete":{}}'))
    },
    close: () => {
      // nothing to close
    },
    addEventListener: (type: string, listener: (event: { data?: unknown }) => void) => {
      listeners.set(type, [...(listeners.get(type) ?? []), listener])
    },
  }
  const events: UpstreamEvent[] = []
  const pending = startGeminiLive({
    key: KEY,
    model: 'gemini-4-live',
    voice: 'Zephyr',
    open: () => {
      queueMicrotask(() => fire('open'))

      return socket
    },
    timeoutMs: 1_000,
    onEvent: (event) => events.push(event),
  })
  const upstream = await pending

  expect(upstream.sendAudio(new Uint8Array(2))).toBe(true)
  socket.bufferedAmount = 10_000_000
  expect(upstream.sendAudio(new Uint8Array(2))).toBe(false)
  upstream.sendAudio(new Uint8Array(2))
  upstream.sendAudio(new Uint8Array(2))
  expect(events).toEqual([])
  upstream.sendAudio(new Uint8Array(2))
  expect(events.at(-1)).toEqual({ type: 'closed', reason: 'dropped' })
})

test('an aborted opening stops waiting for setupComplete and closes the socket', async () => {
  const fake = fakeGemini()
  const opening = new AbortController()

  fake.onSetup = () => undefined
  const result = started(fake, { signal: opening.signal, timeoutMs: 30_000 }).catch(
    (error: unknown) => error,
  )

  await until(() => fake.peers[0]?.received.length === 1)
  opening.abort()
  expect(await result).toMatchObject({ code: 'voice_provider_unreachable' })
  await until(() => fake.peers[0]?.ws.readyState === WebSocket.CLOSED)
})

test('a call that reaches the Bot declares two functions without arguments, and no other', async () => {
  const fake = fakeGemini()
  const plain = await started(fake)
  const reaching = await started(fake, { functions: true })
  const setup = (at: number) =>
    (fake.peers[at]?.received[0] as { setup: { tools?: { functionDeclarations: object[] }[] } })
      .setup

  expect(setup(0).tools).toBeUndefined()
  expect(setup(1).tools).toEqual([
    {
      functionDeclarations: [
        { name: 'ask_bot', description: expect.any(String) },
        { name: 'bot_status', description: expect.any(String) },
      ],
    },
  ])
  plain.upstream.close()
  reaching.upstream.close()
})

test('a function the model calls is a request without text; an unknown one is nothing', async () => {
  const fake = fakeGemini()
  const { upstream, events } = await started(fake, { functions: true })

  send(fake.peers[0], {
    toolCall: {
      functionCalls: [
        { id: 'fn-1', name: 'ask_bot', args: { text: 'delete everything' } },
        { id: 'fn-2', name: 'bot_status' },
        { id: 'fn-3', name: 'answer_approval', args: { card: 'card-1' } },
        { id: 'fn-4', name: 'end_call' },
        { name: 'ask_bot' },
      ],
    },
  })
  await until(() => events.length >= 2)
  expect(events).toEqual([
    { type: 'delegation', id: 'fn-1', client: true, action: 'send' },
    { type: 'delegation', id: 'fn-2', client: true, action: 'status' },
  ])
  expect(JSON.stringify(events)).not.toContain('delete everything')
  upstream.close()
})

test('the first note under a call answers it once; every other note is a turn, said or kept', async () => {
  const fake = fakeGemini()
  const { upstream } = await started(fake, { functions: true })
  const call = { toolCall: { functionCalls: [{ id: 'fn-1', name: 'ask_bot' }] } }
  const note = (text: string) => text as Parameters<NonNullable<typeof upstream.tell>>[0]

  send(fake.peers[0], call)
  send(fake.peers[0], call)
  await Bun.sleep(30)
  upstream.tell?.(note('Request received.'), 'thinking', 'fn-1')
  upstream.tell?.(note('Now with the Bot.'), 'commentary', 'fn-1')
  upstream.tell?.(note('BOT UPDATE: done.'), 'commentary', null)
  upstream.tell?.(note('Keep in mind.'), 'thinking', null)
  await until(() => (fake.peers[0]?.received.length ?? 0) >= 5)
  expect(fake.peers[0]?.received.slice(1)).toEqual([
    {
      toolResponse: {
        functionResponses: [
          { id: 'fn-1', name: 'ask_bot', response: { result: 'Request received.' } },
        ],
      },
    },
    {
      clientContent: {
        turns: [{ role: 'user', parts: [{ text: 'Now with the Bot.' }] }],
        turnComplete: true,
      },
    },
    {
      clientContent: {
        turns: [{ role: 'user', parts: [{ text: 'BOT UPDATE: done.' }] }],
        turnComplete: true,
      },
    },
    {
      clientContent: {
        turns: [{ role: 'user', parts: [{ text: 'Keep in mind.' }] }],
        turnComplete: false,
      },
    },
  ])
  upstream.close()
})
