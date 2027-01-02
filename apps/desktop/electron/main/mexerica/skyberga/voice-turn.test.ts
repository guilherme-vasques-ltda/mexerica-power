// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The real voice put together, with a fake microphone and a fake voice program: nothing is said over
// the person, so nothing of what they ask is lost to the protection against hearing itself.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'

import { createPanelVoice } from './panel-voice.ts'
import { createAnswerAloud } from './voice/answer-aloud.ts'
import { withoutOwnVoice } from './voice/own-voice.ts'
import { createSpeech } from './voice/speech.ts'

import type { PanelVoiceOptions } from './panel-voice-types.ts'
import type { AsrEngine, AsrEvent } from './voice/asr.ts'

const wait = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms))

async function rig() {
  const listeners = new Set<(event: AsrEvent) => void>()
  const sent: string[] = []
  /** What the recognizer wrote since it was last told to forget. */
  let words = ''
  let speechId = ''
  const state = { name: true, live: false }
  /** What the voice program was asked to do. */
  const asked: { op: string; listen?: boolean }[] = []
  const emit = (event: AsrEvent) => {
    for (const listener of listeners) listener(event)
  }
  const microphone: AsrEngine = {
    id: 'fake',
    onEvent(listener) {
      listeners.add(listener)

      return () => void listeners.delete(listener)
    },
    start: async () => {
      emit({ type: 'ready' })

      return true
    },
    forget() {
      words = ''
    },
    stop: async () => {},
    cancel() {},
  }
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    kill: () => true,
  })

  child.stdin.on('data', (data: Buffer) => {
    for (const line of String(data).split('\n').filter(Boolean)) {
      const message = JSON.parse(line) as { op: string; speechId: string }

      asked.push(message)
      if (message.op === 'say') speechId = message.speechId
    }
  })
  const speech = createSpeech({
    platform: 'darwin',
    executable: '/opt/skyberga-voice',
    launch: (() => child) as never,
    theirs: () => aloud.theirs(),
    hears: () => voice.turn().mic,
  })
  const aloud = createAnswerAloud({
    speech,
    locale: () => 'pt-BR',
    answered: () => voice.answered(),
  })
  const voice = createPanelVoice({
    asr: withoutOwnVoice(microphone, speech, () => {
      if (aloud.over()) voice.answered()
    }),
    settings: () => ({
      quick: {
        enabled: true,
        voiceLocal: true,
        voiceContinuous: state.name,
        wakeWord: 'skyberga',
        words: [],
      },
      listenWhilePointing: false,
    }),
    session: () => ({ id: 's', pointing: false }),
    liveOn: () => state.live,
    microphone: { granted: () => true, ask: async () => true },
    control: () => true,
    instant: async () => ({ handled: false }),
    send: (text: string) => sent.push(text),
    show: () => {},
    used: () => {},
    work: {
      activity: () => ({ step: null, hold: false }),
      paused: () => false,
      onActivity: () => () => {},
    },
    onTurn: () => {
      aloud.turn('talking', voice.theirs())
      speech.turned()
    },
    locale: () => 'pt-BR',
  } as unknown as PanelVoiceOptions)

  voice.refresh()
  await wait()

  return {
    aloud,
    asked,
    state,
    sent,
    speech,
    voice,
    /** One more stretch of what the person says. */
    async hear(text: string) {
      words = `${words} ${text}`.trim()
      emit({ type: 'partial', text: words })
      await wait()
    },
    async silence() {
      const text = words

      words = ''
      emit({ type: 'final', text })
      await wait()
    },
    /** The voice program begins or ends its part, when it was asked for one. */
    async sound(type: 'start' | 'end' | 'over') {
      if (speechId) child.stdout.write(JSON.stringify({ type, speechId, part: 0 }) + '\n')
      await wait()
    },
  }
}

test('called by its name alone, an answer that arrives takes nothing from the request', async () => {
  const r = await rig()

  await r.hear('Skyberga')
  await r.silence()
  r.aloud.hear('a', 'Pronto. ', false)
  assert.equal(r.speech.saying(), null)
  await r.sound('start')
  await r.hear('não')
  await r.sound('end')
  await wait(430)
  await r.hear('apaga a pasta Fotos')
  await r.silence()
  assert.deepEqual(r.sent, ['não apaga a pasta Fotos'])
  r.aloud.hear('b', 'Certo.', true)
  assert.equal(r.speech.saying(), 'Certo.', 'the request is over, so its answer is said')
  r.voice.dispose()
})

test('nothing else may speak on the turn of the person either', async () => {
  const r = await rig()

  await r.hear('Skyberga, não')
  assert.equal(r.speech.say(['Este é o botão Salvar.'], 'pt-BR'), null)
  await r.sound('start')
  await r.hear('apaga a pasta Fotos')
  await r.sound('end')
  await wait(430)
  await r.silence()
  assert.deepEqual(r.sent, ['não apaga a pasta Fotos'])
  assert.ok(r.speech.say(['Este é o botão Salvar.'], 'pt-BR'))
  r.voice.dispose()
})

test('an old answer that ends does not change the wait after the name', async () => {
  const r = await rig()

  await r.hear('Skyberga')
  await r.silence()
  r.aloud.hear('a', 'Antiga.', true)
  assert.equal(r.voice.theirs(), true)
  r.aloud.hear('b', 'Outra. ', false)
  assert.equal(r.speech.saying(), null)
  r.voice.dispose()
})

test('after an answer, waiting for one more request is nobody’s turn', async () => {
  const r = await rig()

  r.voice.answered()
  assert.notEqual(r.voice.turn().until, null)
  assert.equal(r.voice.theirs(), false)
  r.aloud.hear('a', 'Aviso. ', false)
  assert.equal(r.speech.saying(), 'Aviso.')
  r.voice.dispose()
})

for (const [what, now] of [
  ['the person turns the name off', { name: false }],
  ['Live starts', { live: true }],
] as const)
  test(`when ${what}, the voice stops listening too, and goes on talking`, async () => {
    const r = await rig()

    r.aloud.hear('a', 'Um. ', false)
    await r.sound('start')
    assert.equal(r.asked.at(-1)?.listen, true)
    Object.assign(r.state, now)
    r.voice.refresh()
    await wait()
    assert.equal(r.voice.turn().mic, false)
    assert.equal(r.asked.at(-1)?.op, 'deaf')
    r.aloud.hear('a', 'Um. Dois. ', false)
    await wait()
    assert.deepEqual(
      r.asked.map(({ op }) => op),
      ['say', 'deaf', 'more'],
    )
    assert.equal(r.speech.saying(), 'Um. Dois.')
    r.voice.dispose()
  })

test('whoever talked over the answer does not go on without the name', async () => {
  const r = await rig()

  r.aloud.hear('a', 'Um. ', false)
  await r.sound('start')
  await r.sound('over')
  assert.equal(r.speech.saying(), null)
  r.aloud.hear('a', 'Um. Dois.', true)
  await wait(430)
  assert.equal(r.voice.turn().until, null)
  r.aloud.hear('b', 'Outra.', true)
  await r.sound('start')
  await r.sound('end')
  await wait(430)
  assert.notEqual(r.voice.turn().until, null)
  r.voice.dispose()
})
