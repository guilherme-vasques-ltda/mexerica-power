// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SKYBERGA_LIVE_CAPTION_IPC } from '../../../../../../packages/skyberga/src/v1.5.ts'
import type { LiveCaption } from '../../../../../../packages/skyberga/src/v1.5.ts'
import type { LiveConfig, SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { IpcMain, WebContents } from 'electron'
import { createSkybergaLiveBridge } from '../../../preload-parts/skyberga-live.ts'
import { connectGeminiDuplex } from './gemini-duplex.ts'
import { connectGemini } from './gemini-live.ts'
import { createLiveController } from './live-controller.ts'
import type { AudioEvents } from './live-audio.ts'
import { registerLiveIpc } from './live-ipc.ts'
import { captionLines, refused } from './live-transport.ts'
import type { Events, Socket, Speaker } from './live-transport.ts'
import { connectOpenAILive } from './openai-live.ts'
import { connectOpenAI } from './openai-realtime.ts'

class FakeSocket extends EventTarget {
  readonly sent: Record<string, unknown>[] = []
  readyState = 1
  bufferedAmount = 0
  binaryType = 'arraybuffer'
  constructor() {
    super()
    queueMicrotask(() => this.dispatchEvent(new Event('open')))
  }
  send(data: string) {
    const message = JSON.parse(data) as Record<string, unknown>

    this.sent.push(message)
    if (message.setup) this.receive({ setupComplete: {} })
    if (message.type === 'session.update') this.receive({ type: 'session.updated' })
    if (message.type === 'session.start') this.receive({ type: 'session.started' })
    if (message.event_type === 'interaction.connect')
      this.receive({ event_type: 'interaction.connected' })
  }
  receive(data: object) {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(data) }))
  }
  close() {
    this.readyState = 3
  }
}

const config = (provider: LiveConfig['provider'], voiceEnabled = true): LiveConfig => ({
  provider,
  credentialSource: 'byok',
  voiceEnabled,
  videoEnabled: !voiceEnabled,
  maxFps: voiceEnabled ? 0 : 1,
})

function rig() {
  const lines: [Speaker, string][] = []
  const sockets: FakeSocket[] = []
  const events: Events = {
    audio() {},
    voice() {},
    done() {},
    disconnected() {},
    tool: async () => refused('failed'),
    caption: (speaker, text) => lines.push([speaker, text]),
  }
  const socket = () => {
    const value = new FakeSocket()

    sockets.push(value)

    return value as unknown as Socket
  }

  return { lines, sockets, events, socket, last: () => sockets.at(-1)! }
}

test('caption lines grow by piece, start over when the speaker changes or the turn ends', () => {
  const lines: [Speaker, string][] = []
  const captions = captionLines({ caption: (speaker, text) => lines.push([speaker, text]) })

  captions.add('user', 'Abre ')
  captions.add('user', 'o Safari')
  captions.add('model', 'Abrindo')
  captions.add('user', 'agora', true)
  captions.add('model', ' o Safari')
  captions.end()
  captions.add('model', 'Pronto')
  captions.add('user', '')
  captions.add('user', 42)
  assert.deepEqual(lines, [
    ['user', 'Abre '],
    ['user', 'Abre o Safari'],
    ['model', 'Abrindo'],
    ['user', 'agora'],
    ['model', 'Abrindo o Safari'],
    ['model', 'Pronto'],
  ])
  captionLines({}).add('user', 'no listener')
})

test('Gemini Live asks for both transcriptions and turns them into captions', async () => {
  const { lines, events, socket, last } = rig()
  const live = await connectGemini(
    config('gemini_live'),
    'auth_tokens/one',
    new AbortController().signal,
    events,
    socket,
  )
  const setup = last().sent[0]!.setup as Record<string, unknown>

  assert.deepEqual(setup.inputAudioTranscription, {})
  assert.deepEqual(setup.outputAudioTranscription, {})
  last().receive({ serverContent: { inputTranscription: { text: 'Abre ' } } })
  last().receive({ serverContent: { inputTranscription: { text: 'o Safari' } } })
  last().receive({ serverContent: { outputTranscription: { text: 'Abrindo' } } })
  last().receive({ serverContent: { outputTranscription: { text: ' o Safari' } } })
  last().receive({ serverContent: { turnComplete: true } })
  last().receive({ serverContent: { outputTranscription: { text: 'Mais algo?' } } })
  last().receive({ serverContent: { inputTranscription: { text: { nested: true } } } })
  assert.deepEqual(lines, [
    ['user', 'Abre '],
    ['user', 'Abre o Safari'],
    ['model', 'Abrindo'],
    ['model', 'Abrindo o Safari'],
    ['model', 'Mais algo?'],
  ])
  live.close()
})

test('OpenAI Realtime asks for input transcription and captions both sides', async () => {
  const { lines, events, socket, last } = rig()
  const live = await connectOpenAI(
    config('openai_realtime'),
    'secret',
    new AbortController().signal,
    events,
    socket,
  )
  const session = last().sent[0]!.session as { audio: { input: Record<string, unknown> } }

  assert.deepEqual(session.audio.input.transcription, { model: 'gpt-live-transcribe' })
  last().receive({ type: 'response.created' })
  last().receive({ type: 'response.output_audio_transcript.delta', delta: 'Claro, ' })
  last().receive({
    type: 'conversation.item.input_audio_transcription.completed',
    transcript: 'Abre o Safari',
  })
  last().receive({ type: 'response.output_audio_transcript.delta', delta: 'abrindo' })
  last().receive({ type: 'response.output_audio_transcript.done', transcript: 'Claro, abrindo.' })
  last().receive({ type: 'response.done' })
  last().receive({ type: 'response.created' })
  live.interrupt()
  last().receive({ type: 'response.output_audio_transcript.delta', delta: 'cortado' })
  assert.deepEqual(lines, [
    ['model', 'Claro, '],
    ['user', 'Abre o Safari'],
    ['model', 'Claro, abrindo'],
    ['model', 'Claro, abrindo.'],
  ])
  live.close()
})

test('OpenAI Realtime without voice captions the text answer', async () => {
  const { lines, events, socket, last } = rig()
  const live = await connectOpenAI(
    config('openai_realtime', false),
    'secret',
    new AbortController().signal,
    events,
    socket,
  )

  last().receive({ type: 'response.output_text.delta', delta: 'Vejo ' })
  last().receive({ type: 'response.output_text.done', text: 'Vejo a tela.' })
  assert.deepEqual(lines, [
    ['model', 'Vejo '],
    ['model', 'Vejo a tela.'],
  ])
  live.close()
})

test('duplex captions settled transcript pieces by their source and skips interim ones', async () => {
  const { lines, events, socket, last } = rig()
  const live = await connectGeminiDuplex(
    config('gemini_duplex'),
    { interaction: 'i-1', token: 't-1' },
    new AbortController().signal,
    events,
    socket,
  )

  last().receive({ event_type: 'output.transcript.start', transcript_id: 'a', source: 'user' })
  last().receive({
    event_type: 'output.transcript.delta',
    transcript_id: 'a',
    transcription_type: 'interim',
    text: 'Ab',
  })
  last().receive({
    event_type: 'output.transcript.delta',
    transcript_id: 'a',
    transcription_type: 'final',
    text: 'Abre o Safari',
  })
  last().receive({ event_type: 'output.transcript.stop', transcript_id: 'a' })
  last().receive({ event_type: 'output.transcript.delta', transcript_id: 'a', text: 'late' })
  last().receive({ event_type: 'output.transcript.start', transcript_id: 'b', source: 'model' })
  last().receive({ event_type: 'output.transcript.delta', transcript_id: 'b', text: 'Abrindo' })
  assert.deepEqual(lines, [
    ['user', 'Abre o Safari'],
    ['model', 'Abrindo'],
  ])
  live.close()
})

test('GPT-Live captions its transcript deltas, and drops speech cut by Esc', async () => {
  const { lines, events, socket, last } = rig()
  const live = await connectOpenAILive(
    config('openai_live'),
    'key',
    new AbortController().signal,
    events,
    () => socket(),
  )

  last().receive({ type: 'session.input_transcript.delta', delta: 'Que horas ' })
  last().receive({ type: 'session.input_transcript.delta', delta: 'são?' })
  last().receive({ type: 'session.output_transcript.delta', delta: 'São dez' })
  live.interrupt()
  last().receive({ type: 'session.output_transcript.delta', delta: ' horas' })
  assert.deepEqual(lines, [
    ['user', 'Que horas '],
    ['user', 'Que horas são?'],
    ['model', 'São dez'],
  ])
  live.close()
})

const owner = { deviceId: 'd', userId: 'u', conversationId: 'c' }
const grant: SkybergaGrant = { sessionId: 'live', generation: 3, ...owner, mode: 'show' }
const scope = { sessionId: grant.sessionId, generation: grant.generation }

test('GPT-Live sends only admitted PCM and routes the synthetic reply back to playback', async (t) => {
  const { sockets, socket, last } = rig()
  let releaseMic!: () => void
  const mic = new Promise<void>((resolve) => {
    releaseMic = resolve
  })
  const played: number[][] = []
  let input!: AudioEvents
  let closed = 0
  const live = createLiveController({
    grant: () => grant,
    blocked: () => null,
    connect: (config, signal, events) =>
      connectOpenAILive(config, 'fixture', signal, events, socket),
    openAudio: async (_, events) => {
      input = events
      await mic

      return {
        play(bytes) {
          played.push([...bytes])

          return true
        },
        async interrupt() {},
        mute() {},
        close() {
          closed++
        },
      }
    },
    capture: async () => null,
    tool: async () => refused('failed'),
    cancelTools() {},
  })

  t.after(() => live.dispose())
  live.sync(scope)
  const pending = live.command({ ...scope, type: 'startLive', config: config('openai_live') })
  const early = Uint8Array.of(6, 7, 8, 9)

  assert.equal(live.snapshot()?.broadcast.state, 'live_connecting')
  input.audio(early)
  assert.equal(sockets.length, 0)
  assert.deepEqual([...early], [0, 0, 0, 0])
  releaseMic()
  assert.ok((await pending).ok)
  input.audio(Uint8Array.of(4, 0, 6, 0))
  const append = last().sent.find((item) => item.type === 'session.input_audio.append')

  assert.ok(typeof append?.audio === 'string')
  assert.deepEqual([...Buffer.from(append.audio, 'base64')], [4, 0, 5, 0, 6, 0])
  last().receive({ type: 'session.output_audio.delta', delta: 'CAAKAA==' })
  assert.deepEqual(played, [[8, 0, 10, 0]])
  assert.equal(live.snapshot()?.broadcast.state, 'live_speaking')
  input.drained()
  assert.equal(live.snapshot()?.broadcast.state, 'live_listening')
  input.lost('mic_unavailable')
  assert.equal(live.snapshot()?.broadcast.pausedReason, 'mic_unavailable')
  assert.equal(last().readyState, 3)
  assert.equal(closed, 1)
})

function controller() {
  let provider: Events | undefined
  const live = createLiveController({
    grant: () => grant,
    blocked: () => null,
    connect: async (_config, _signal, events) => {
      provider = events

      return { close() {}, interrupt() {}, mute() {}, audio: () => true, frame: () => true }
    },
    openAudio: async () => assert.fail('video-only should not open the microphone'),
    capture: async () => null,
    tool: async () => refused('failed'),
    cancelTools() {},
  })

  return { live, provider: () => provider! }
}

test('the controller publishes captions and steps of the running stream only', async () => {
  const { live, provider } = controller()
  const seen: LiveCaption[] = []

  live.caption.subscribe((caption) => seen.push(caption))
  live.sync(scope)
  assert.equal(live.caption.step(grant, 'Clicando em Salvar'), false)
  const started = await live.command({
    ...scope,
    type: 'startLive',
    config: config('gemini_live', false),
  })

  assert.equal(started.ok, true)
  provider().caption?.('user', '  Abre\no Safari ')
  provider().caption?.('model', '\u0007')
  assert.equal(live.caption.step(grant, 'Clicando em Salvar'), true)
  assert.equal(live.caption.step({ ...grant, generation: 2 }, 'Velho'), false)
  assert.equal(live.caption.step({ ...grant, mode: 'act' }, 'Outro'), false)
  assert.equal(live.caption.step(grant, ' \n '), false)
  assert.deepEqual(seen, [
    { ...scope, kind: 'user', text: 'Abre o Safari' },
    { ...scope, kind: 'step', text: 'Clicando em Salvar' },
  ])
  live.sync({ ...scope, generation: 4 })
  provider().caption?.('user', 'depois')
  assert.equal(live.caption.step({ ...grant, generation: 4 }, 'Digitando'), false)
  assert.equal(seen.length, 2)
  live.dispose()
})

test('captions reach only the owner frame on their own channel, and the preload reads them again', async () => {
  const { live, provider } = controller()
  const sent: [string, unknown][] = []
  const frame = {
    url: 'app://./index.html',
    send: (channel: string, value: unknown) => sent.push([channel, value]),
  }
  const sender = { isDestroyed: () => false, mainFrame: frame } as unknown as WebContents
  const ipc = {
    handle() {},
    removeHandler() {},
  } as unknown as Pick<IpcMain, 'handle' | 'removeHandler'>
  let current = owner
  const off = registerLiveIpc(
    ipc,
    live,
    () => ({ url: frame.url, owner: () => current, approvalFocused: () => false }),
    () => owner,
    () => [sender],
    async () => ({ saved: false }),
  )

  live.sync(scope)
  await live.command({ ...scope, type: 'startLive', config: config('gemini_live', false) })
  provider().caption?.('model', 'Abrindo o Safari')
  current = { ...owner, conversationId: 'other' }
  provider().caption?.('model', 'Não vai')
  current = owner
  live.caption.step(grant, 'Digitando…')
  const captions = sent.filter(([channel]) => channel === SKYBERGA_LIVE_CAPTION_IPC)

  assert.deepEqual(
    captions.map(([, value]) => value),
    [
      { ...scope, kind: 'model', text: 'Abrindo o Safari' },
      { ...scope, kind: 'step', text: 'Digitando…' },
    ],
  )

  let receive: ((event: unknown, data: unknown) => void) | undefined
  const bridge = createSkybergaLiveBridge(
    {
      invoke: async () => null,
      on: (channel, callback) => {
        if (channel === SKYBERGA_LIVE_CAPTION_IPC) receive = callback
      },
      removeListener: () => {
        receive = undefined
      },
    },
    true,
  )!
  const heard: LiveCaption[] = []
  const stop = bridge.onCaption((caption) => heard.push(caption))

  for (const [, value] of captions) receive?.({}, value)
  receive?.({}, { ...scope, kind: 'model', text: 'x', extra: true })
  receive?.({}, { ...scope, kind: 'tool', text: 'x' })
  receive?.({}, { ...scope, kind: 'model', text: 'a\nb' })
  assert.deepEqual(
    heard,
    captions.map(([, value]) => value),
  )
  stop()
  assert.equal(receive, undefined)
  off()
})
