// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { LiveConfig } from '../../../../../../packages/skyberga/src/v1.4.ts'
import { GEMINI_DUPLEX_MODEL } from './gemini-duplex.ts'
import { liveOffered, setLiveOffer } from './live-offer.ts'
import { createLiveProvider, liveAccounts } from './live-provider.ts'
import { OPENAI_LIVE_MODEL } from './openai-live.ts'
import type { Events, Socket, ToolCall, ToolOutcome } from './live-transport.ts'

class MockSocket extends EventTarget {
  readonly sent: Record<string, unknown>[] = []
  readyState = 1
  bufferedAmount = 0
  binaryType = 'arraybuffer'

  send(data: string) {
    const message = JSON.parse(data)

    this.sent.push(message)
    if (message.event_type === 'interaction.connect')
      this.receive({ event_type: 'interaction.connected' })
    if (message.type === 'session.start') this.receive({ type: 'session.started' })
  }
  receive(data: object) {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(data) }))
  }
  close() {
    this.readyState = 3
  }
  opened() {
    queueMicrotask(() => this.dispatchEvent(new Event('open')))

    return this as unknown as Socket
  }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 5))
const KEY = 'key-of-the-person'
const duplex: LiveConfig = {
  provider: 'gemini_duplex',
  credentialSource: 'byok',
  voiceEnabled: true,
  videoEnabled: true,
  maxFps: 1,
}
const gptLive: LiveConfig = {
  provider: 'openai_live',
  credentialSource: 'byok',
  voiceEnabled: true,
  videoEnabled: false,
  maxFps: 0,
}

function events(tool: (call: ToolCall) => Promise<ToolOutcome> = async () => ({ ok: true })) {
  const log = { audio: 0, tools: [] as ToolCall[] }
  const value: Events = {
    audio() {
      log.audio++
    },
    voice() {},
    done() {},
    disconnected() {},
    tool: (call) => {
      log.tools.push(call)

      return tool(call)
    },
  }

  return { log, value }
}

const duplexFetch =
  (bodies: unknown[], status = 200): typeof fetch =>
  async (url, init) => {
    assert.equal(new Headers(init?.headers).get('x-goog-api-key'), KEY)
    bodies.push(JSON.parse(init?.body as string))
    if (status !== 200) return Response.json({}, { status })

    return String(url).endsWith('/auth_tokens')
      ? Response.json({ auth_token: 'token-duplex' })
      : Response.json({ id: 'interaction-1' })
  }

test('Duplex forwards its own status and final billing totals without reconnecting after completion', async () => {
  const socket = new MockSocket()
  const log: unknown[] = []
  const base = events().value
  const connect = createLiveProvider({
    cloud: async () => assert.fail('cloud'),
    key: async () => KEY,
    socket: () => socket.opened(),
    fetch: duplexFetch([]),
  })
  const live = await connect(duplex, new AbortController().signal, {
    ...base,
    duplexUsage: (usage, final) => log.push({ usage, final }),
    disconnected: () => log.push('closed'),
  })

  socket.receive({ event_type: 'usage_update', usage: { total_audio_seconds: 5 } })
  socket.receive({ event_type: 'interaction.status_update', usage: { total_audio_seconds: '11' } })
  socket.receive({
    event_type: 'interaction.status_update',
    interaction_id: 'unrelated',
    usage: { total_audio_seconds: 11 },
  })
  socket.receive({
    event_type: 'interaction.status_update',
    interaction_id: 'interaction-1',
    usage: { total_audio_seconds: 6, total_thought_tokens: 150 },
  })
  socket.receive({
    event_type: 'interaction.completed',
    interaction: { id: 'interaction-1', usage: { total_audio_video_seconds: 4 } },
  })
  assert.deepEqual(log, [
    { usage: { audioSeconds: 6, thought: 150 }, final: false },
    { usage: { videoSeconds: 4 }, final: true },
    'closed',
  ])
  assert.equal(
    socket.sent.filter(({ event_type }) => event_type === 'interaction.connect').length,
    1,
  )
  live.close()
})

test('the beta providers use the key of their own provider, and never Mexerica Cloud', async () => {
  assert.equal(liveAccounts.gemini_duplex, liveAccounts.gemini_live)
  assert.equal(liveAccounts.openai_live, liveAccounts.openai_realtime)
  for (const config of [duplex, gptLive]) {
    const live = createLiveProvider({
      cloud: async () => assert.fail('cloud'),
      key: async () => assert.fail('key'),
    })

    await assert.rejects(
      live({ ...config, credentialSource: 'cloud' }, new AbortController().signal, events().value),
      { code: 'live_policy_denied' },
    )
  }
})

test('duplex creates an unstored session with only read tools, and the key never goes on the socket', async () => {
  const socket = new MockSocket()
  const bodies: unknown[] = []
  const seen = events()
  let address = ''
  const live = createLiveProvider({
    cloud: async () => assert.fail('cloud'),
    key: async () => KEY,
    fetch: duplexFetch(bodies),
    socket(url) {
      address = url

      return socket.opened()
    },
  })
  const transport = await live(duplex, new AbortController().signal, seen.value)
  const [created, minted] = bodies as Record<string, unknown>[]

  assert.equal(created.model, GEMINI_DUPLEX_MODEL)
  assert.equal(created.store, false)
  assert.deepEqual((created.tools as { name: string }[]).map((tool) => tool.name).sort(), [
    'check',
    'draw',
    'find',
    'show',
  ])
  assert.equal(typeof minted.expire_time, 'string')
  assert.equal(new URL(address).hostname, 'generativelanguage.googleapis.com')
  assert.equal(new URL(address).searchParams.get('auth_token'), 'token-duplex')
  assert.doesNotMatch(address, new RegExp(KEY))
  assert.deepEqual(socket.sent[0], { event_type: 'interaction.connect', id: 'interaction-1' })
  assert.ok(transport.audio(new Uint8Array([1, 2])))
  assert.equal(socket.sent.at(-1)?.event_type, 'input.audio.append')
  assert.ok(transport.frame(new Uint8Array([9])))
  assert.equal(socket.sent.at(-1)?.mime_type, 'image/jpeg')
  transport.close()
  assert.equal(socket.sent.at(-1)?.event_type, 'interaction.complete')
})

test('duplex answers every tool call honestly and never runs a click', async () => {
  const socket = new MockSocket()
  const seen = events()
  const live = createLiveProvider({
    cloud: async () => assert.fail('cloud'),
    key: async () => KEY,
    fetch: duplexFetch([]),
    socket: () => socket.opened(),
  })
  const transport = await live(duplex, new AbortController().signal, seen.value)
  const results = () => socket.sent.filter((each) => each.event_type === 'function_result')

  socket.receive({ event_type: 'function_call', call_id: 'a1', name: 'act', arguments: {} })
  socket.receive({ event_type: 'function_call', call_id: 's1', name: 'show', arguments: {} })
  await tick()
  assert.deepEqual(
    seen.log.tools.map((call) => call.tool),
    ['show'],
  )
  assert.deepEqual(
    results().map(({ call_id, is_error, result }) => ({ call_id, is_error, result })),
    [
      { call_id: 'a1', is_error: true, result: { ok: false, status: 'failed' } },
      { call_id: 's1', is_error: false, result: { ok: true, status: 'done' } },
    ],
  )
  transport.close()
})

test('after Esc, duplex drops the audio already on its way, and a tool from before is cancelled', async () => {
  const socket = new MockSocket()
  let finish: (outcome: ToolOutcome) => void = () => {}
  const seen = events(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  const live = createLiveProvider({
    cloud: async () => assert.fail('cloud'),
    key: async () => KEY,
    fetch: duplexFetch([]),
    socket: () => socket.opened(),
  })
  const transport = await live(duplex, new AbortController().signal, seen.value)
  const audio = { event_type: 'output.audio.append', data: Buffer.alloc(4).toString('base64') }

  socket.receive(audio)
  assert.equal(seen.log.audio, 1)
  socket.receive({ event_type: 'function_call', call_id: 'f1', name: 'find', arguments: {} })
  transport.interrupt()
  socket.receive(audio)
  assert.equal(seen.log.audio, 1)
  finish({ ok: true })
  await tick()
  assert.deepEqual(socket.sent.at(-1)?.result, { ok: false, status: 'cancelled' })
  transport.close()
})

test('a duplex key Google refuses is the duplex key error, and nothing opens', async () => {
  const live = createLiveProvider({
    cloud: async () => assert.fail('cloud'),
    key: async () => KEY,
    fetch: duplexFetch([], 403),
    socket: () => assert.fail('socket'),
  })

  await assert.rejects(live(duplex, new AbortController().signal, events().value), {
    code: 'gemini_duplex_invalid_key',
  })
})

test('GPT-Live 1.2 is voice only, unstored, and carries the key only in a header', async () => {
  const socket = new MockSocket()
  let target = ''
  let auth = ''
  const live = createLiveProvider({
    cloud: async () => assert.fail('cloud'),
    key: async () => KEY,
    fetch: async (url, init) => {
      assert.equal(new URL(String(url)).hostname, 'api.openai.com')
      assert.equal(new Headers(init?.headers).get('authorization'), `Bearer ${KEY}`)

      return Response.json({ data: [] })
    },
    keyedSocket(url, headers) {
      target = url
      auth = headers.authorization

      return socket.opened()
    },
  })
  const transport = await live(gptLive, new AbortController().signal, events().value)
  const session = socket.sent[0].session as Record<string, unknown>

  assert.equal(new URL(target).hostname, 'api.openai.com')
  assert.doesNotMatch(target, new RegExp(KEY))
  assert.equal(auth, `Bearer ${KEY}`)
  assert.equal(socket.sent[0].type, 'session.start')
  assert.equal(session.model, OPENAI_LIVE_MODEL)
  assert.equal(session.store, false)
  assert.equal(transport.frame(new Uint8Array([1])), false)
  assert.ok(transport.audio(new Uint8Array([1, 2])))
  assert.equal(socket.sent.at(-1)?.type, 'session.input_audio.append')
  transport.close()
})

test('a GPT-Live key OpenAI refuses is the GPT-Live key error, and nothing opens', async () => {
  const live = createLiveProvider({
    cloud: async () => assert.fail('cloud'),
    key: async () => KEY,
    fetch: async () => Response.json({}, { status: 401 }),
    keyedSocket: () => assert.fail('socket'),
  })

  await assert.rejects(live(gptLive, new AbortController().signal, events().value), {
    code: 'openai_live_invalid_key',
  })
})

test('a provider the server leaves out of its list is not started, and an older server changes nothing', async () => {
  const live = createLiveProvider({
    cloud: async () => assert.fail('cloud'),
    key: async () => assert.fail('key'),
  })

  try {
    setLiveOffer(['gemini_live', 'openai_realtime', 'not-a-provider'])
    assert.equal(liveOffered('gemini_live'), true)
    for (const config of [duplex, gptLive])
      await assert.rejects(live(config, new AbortController().signal, events().value), {
        code: 'live_policy_denied',
      })
    setLiveOffer([])
    assert.equal(liveOffered('gemini_live'), false)
    setLiveOffer(undefined)
    for (const provider of ['gemini_live', 'gemini_duplex', 'openai_live'] as const)
      assert.equal(liveOffered(provider), true)
  } finally {
    setLiveOffer(undefined)
  }
})
