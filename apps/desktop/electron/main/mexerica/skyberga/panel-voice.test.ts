// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createPanelVoice } from './panel-voice.ts'

import type { PanelVoiceUpdate } from './host-wire.ts'
import type { QuickRunResult } from './quick-runner-types.ts'
import type { AsrEngine, AsrEvent, AsrStartOptions } from './voice/asr.ts'

const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

function rig(over: { granted?: boolean; allow?: boolean; signedOut?: boolean } = {}) {
  const listeners = new Set<(event: AsrEvent) => void>()
  const starts: AsrStartOptions[] = []
  const shown: PanelVoiceUpdate[] = []
  const sent: string[] = []
  const ran: string[] = []
  const controls: string[] = []
  const hurried: string[] = []
  const heard: boolean[] = []
  const quiet: boolean[] = []
  const activity = new Set<() => void>()
  const step = (next: string | null) => {
    state.step = next
    for (const listener of activity) listener()
  }
  const state = {
    session: { id: 's1', pointing: false } as { id: string; pointing: boolean } | null,
    live: false,
    step: null as string | null,
    goesOn: false,
    paused: false,
    locale: 'pt-BR',
    listen: true,
    quick: {
      enabled: true,
      voiceLocal: true,
      voiceContinuous: false,
      quietMusic: true,
      wakeWord: 'skyberga',
      words: [] as string[],
    },
    granted: over.granted ?? true,
    open: false,
    asked: 0,
    /** What the recognizer finishes with when the microphone closes. */
    last: '',
    obeys: true,
    fail: null as Extract<AsrEvent, { type: 'error' }>['code'] | null,
    result: { handled: false } as QuickRunResult,
  }
  const say = (event: AsrEvent) => {
    for (const listener of [...listeners]) listener(event)
  }
  const asr: AsrEngine = {
    id: 'fake',
    onEvent(listener) {
      listeners.add(listener)

      return () => void listeners.delete(listener)
    },
    async start(options) {
      starts.push(options)
      if (state.fail) {
        say({ type: 'error', code: state.fail })

        return true
      }
      state.open = true
      say({ type: 'ready' })

      return true
    },
    hurry: (text) => void hurried.push(text),
    async stop() {
      if (state.last) say({ type: 'final', text: state.last })
      state.open = false
    },
    cancel() {
      state.open = false
    },
  }
  const voice = createPanelVoice({
    asr,
    settings: () => {
      if (over.signedOut) throw new Error('Not signed in')

      return { quick: state.quick, listenWhilePointing: state.listen }
    },
    session: () => state.session,
    liveOn: () => state.live,
    microphone: {
      granted: () => state.granted,
      ask: async () => {
        state.asked++

        return over.allow ?? true
      },
    },
    control: (action) => {
      controls.push(action)

      return state.obeys
    },
    instant: (text) => {
      ran.push(text)

      return state.result
    },
    send: (text) => void sent.push(text),
    show: (update) => void shown.push(update),
    used: () => {},
    quiet: (on) => {
      if (on !== (quiet.at(-1) ?? false)) quiet.push(on)
    },
    work: {
      activity: () => ({
        step: state.step,
        needs: null,
        hold: state.goesOn,
        missed: false,
        job: null,
      }),
      paused: () => state.paused,
      onActivity(listener) {
        activity.add(listener)

        return () => void activity.delete(listener)
      },
    },
    onHearsStop: () => void heard.push(voice.hearsStop()),
    locale: () => state.locale,
    wakeRetryMs: 10,
  })

  return {
    voice,
    state,
    say,
    starts,
    shown,
    sent,
    ran,
    controls,
    hurried,
    heard,
    quiet,
    step,
    activity,
  }
}

test('the sound goes down only while a request is being said', async () => {
  const f = rig()

  f.voice.request('startVoice')
  await settle()
  assert.deepEqual(f.quiet, [true])
  f.voice.request('stopVoice')
  await settle()
  assert.deepEqual(f.quiet, [true, false])

  f.state.quick.voiceContinuous = true
  f.voice.refresh()
  await settle()
  f.say({ type: 'partial', text: 'a letra de uma música' })
  f.say({ type: 'final', text: 'a letra de uma música' })
  await settle()
  assert.equal(f.quiet.length, 2)
  f.say({ type: 'partial', text: 'Skyberga rola' })
  assert.deepEqual(f.quiet.slice(2), [true])
  f.say({ type: 'final', text: 'Skyberga rola para baixo' })
  await settle()
  assert.deepEqual(f.quiet.slice(2), [true, false])
  f.say({ type: 'partial', text: 'Skyberga rola' })
  f.state.session = null
  f.voice.refresh()
  assert.equal(f.quiet.at(-1), false)

  f.state.session = { id: 's2', pointing: false }
  f.state.quick.quietMusic = false
  f.voice.refresh()
  await settle()
  const before = f.quiet.length

  f.say({ type: 'partial', text: 'Skyberga rola' })
  assert.equal(f.quiet.length, before)
  f.voice.dispose()
})

test('the app starts, and the screen locks, with nobody signed in', () => {
  const f = rig({ signedOut: true })

  f.state.session = null
  assert.doesNotThrow(() => f.voice.refresh())
  f.voice.dispose()
})

test('letting go of the button sends what was said, and the box stays as it was', async () => {
  const f = rig()

  assert.equal(f.voice.request('startVoice'), true)
  await settle()
  f.say({ type: 'partial', text: 'explica' })
  assert.deepEqual(f.shown, [{ type: 'phase', phase: 'recording' }])
  f.state.last = 'explica esta tela'
  f.voice.request('stopVoice')
  await settle()
  assert.deepEqual(f.shown.slice(1), [
    { type: 'phase', phase: 'transcribing' },
    { type: 'phase', phase: 'idle' },
  ])
  assert.deepEqual(f.sent, ['explica esta tela'])
  assert.equal(f.state.open, false)
  assert.equal(f.starts[0]?.continuous, false)
  f.voice.dispose()
})

test('a take that may be missing its end fills the box: nothing is done or sent', async () => {
  const f = rig()
  const review = (text: string) => [
    { type: 'transcript', text },
    { type: 'notice', code: 'request_unsure' },
  ]
  const words = () => f.shown.filter(({ type }) => type !== 'phase')

  // The last words never came after the button was let go.
  f.state.result = { handled: true, ok: true, intent: 'scroll' }
  f.voice.request('startVoice')
  await settle()
  f.voice.request('stopVoice')
  f.say({ type: 'final', text: 'rola para', cut: true })
  await settle()
  assert.deepEqual(words(), review('rola para'))

  // The recognizer ended on its own while the button was still held.
  f.shown.length = 0
  f.voice.request('startVoice')
  await settle()
  f.say({ type: 'final', text: 'abre as notas' })
  f.voice.request('stopVoice')
  await settle()
  assert.deepEqual(words(), review('abre as notas'))
  assert.deepEqual([f.ran, f.sent], [[], []])
  f.voice.dispose()
})

test('a short command happens instead of being written, and a refusal is said', async () => {
  const f = rig()

  f.state.result = { handled: true, ok: true, intent: 'scroll' }
  f.state.last = 'rola para baixo'
  f.voice.request('startVoice')
  await settle()
  f.voice.request('stopVoice')
  await settle()
  assert.deepEqual(f.ran, ['rola para baixo'])
  assert.equal(
    f.shown.some(({ type }) => type === 'transcript' || type === 'notice'),
    false,
  )

  f.state.result = { handled: true, ok: false, intent: 'scroll', error: 'quick_not_allowed' }
  f.voice.request('startVoice')
  await settle()
  f.voice.request('stopVoice')
  await settle()
  assert.ok(f.shown.some((u) => u.type === 'notice' && u.code === 'quick_not_allowed'))

  f.state.last = 'para'
  f.voice.request('startVoice')
  await settle()
  f.voice.request('stopVoice')
  await settle()
  assert.deepEqual(f.controls, ['pause'])
  f.voice.dispose()
})

test('"continue" goes on with what is paused, and is sent when nothing is', async () => {
  const f = rig()

  f.state.quick.voiceContinuous = true
  f.voice.refresh()
  await settle()
  f.say({ type: 'final', text: 'Skyberga, continua' })
  await settle()
  assert.deepEqual([f.controls, f.sent], [['resume'], []])
  f.state.obeys = false
  f.say({ type: 'final', text: 'Skyberga, continua' })
  await settle()
  assert.deepEqual(f.sent, ['continua'])
  f.voice.dispose()
})

test('only the name alone or a whole command said to Skyberga closes sooner', async () => {
  const f = rig()

  f.state.quick.voiceContinuous = true
  f.voice.refresh()
  await settle()
  for (const text of [
    'rola para baixo',
    'Skyberga rola',
    'Skyberga abre o Google',
    'Skyberga rola para baixo e clica em salvar',
  ])
    f.say({ type: 'partial', text })
  assert.deepEqual(f.hurried, [])
  f.say({ type: 'partial', text: 'Skyberga rola para baixo' })
  // After the name alone, the command comes on its own, to a recognizer that begins with it.
  f.say({ type: 'partial', text: 'Skyberga' })
  f.say({ type: 'final', text: 'Skyberga' })
  f.say({ type: 'partial', text: 'próxima aba' })
  assert.deepEqual(f.hurried, ['Skyberga rola para baixo', 'Skyberga', 'próxima aba'])
  // Nothing happens before the request is over.
  assert.deepEqual([f.ran, f.sent], [[], []])
  f.voice.dispose()
})

test('a command said after "é..." happens, and any other sentence stays as it was said', async () => {
  const f = rig()

  f.state.quick.voiceContinuous = true
  f.voice.refresh()
  await settle()
  f.say({ type: 'final', text: 'Skyberga é hum rola para baixo' })
  f.say({ type: 'final', text: 'Skyberga é, para' })
  f.say({ type: 'final', text: 'Skyberga é possível abrir isto' })
  f.say({ type: 'final', text: 'Skyberga um texto sobre gatos' })
  await settle()
  assert.equal(f.ran[0], 'rola para baixo')
  assert.deepEqual(f.controls, ['pause'])
  assert.deepEqual(f.sent.slice(1), ['é possível abrir isto', 'um texto sobre gatos'])
  f.voice.dispose()
})

test('"onde está…" is tried on this Mac first, and other questions go straight to the conversation', async () => {
  const f = rig()

  f.state.quick.voiceContinuous = true
  f.voice.refresh()
  await settle()
  f.say({ type: 'final', text: 'Skyberga onde está Salvar' })
  await settle()
  f.say({ type: 'final', text: 'Skyberga como eu salvo isto' })
  await settle()
  assert.deepEqual(f.ran, ['onde está Salvar'])
  assert.deepEqual(f.sent, ['onde está Salvar', 'como eu salvo isto'])
  f.voice.dispose()
})

test('letting go too early throws the take away, even while macOS is asking', async () => {
  const f = rig({ granted: false })

  f.voice.request('startVoice')
  f.voice.request('cancelVoice')
  await settle()
  assert.equal(f.state.asked, 1)
  assert.equal(f.starts.length, 0)
  f.voice.dispose()
})

test('a refused permission or a missing language is said, and no other voice takes over', async () => {
  const f = rig({ granted: false, allow: false })

  assert.equal(f.voice.request('startVoice'), true)
  await settle()
  assert.deepEqual(f.shown, [{ type: 'notice', code: 'voice_permission_denied' }])

  f.state.granted = true
  f.state.fail = 'voice_language_missing'
  assert.equal(f.voice.request('startVoice'), true)
  await settle()
  assert.deepEqual(f.shown.at(-1), { type: 'notice', code: 'voice_language_missing' })
  f.voice.dispose()
})

test('with the voice on this Mac off, the button belongs to the voice of the conversation', async () => {
  const f = rig()

  f.state.quick.voiceLocal = false
  assert.equal(f.voice.request('startVoice'), false)
  assert.equal(f.voice.request('stopVoice'), false)
  await settle()
  assert.equal(f.starts.length, 0)
  f.voice.dispose()
})

test('pointing listens only with permission already given, and fills the question', async () => {
  const f = rig({ granted: false })

  f.state.session = { id: 's1', pointing: true }
  f.voice.refresh()
  await settle()
  assert.equal(f.state.asked, 0)
  assert.equal(f.starts.length, 0)
  f.state.session = { id: 's1', pointing: false }
  f.voice.refresh()

  f.state.granted = true
  f.state.session = { id: 's1', pointing: true }
  f.voice.refresh()
  f.voice.refresh()
  await settle()
  assert.equal(f.starts.length, 1)
  assert.equal(f.starts[0]?.ask, false)
  f.state.last = 'rola para baixo'
  f.state.session = { id: 's1', pointing: false }
  f.voice.refresh()
  await settle()
  assert.deepEqual(f.ran, [])
  assert.ok(f.shown.some((u) => u.type === 'question' && u.text === 'rola para baixo'))
  assert.equal(f.state.open, false)
  f.voice.dispose()
})

test('the wake word sends what comes after it, and the rest is thrown away', async () => {
  const f = rig()

  f.state.quick.voiceContinuous = true
  f.voice.refresh()
  await settle()
  assert.equal(f.starts[0]?.continuous, true)
  assert.deepEqual(f.starts[0]?.hints, ['Skyberga', 'Berga', 'Ei Berga', 'Hey Berga'])
  assert.deepEqual(f.shown, [{ type: 'wake', on: true }])
  f.say({ type: 'final', text: 'vamos almoçar' })
  await settle()
  assert.deepEqual([f.ran, f.sent], [[], []])
  f.say({ type: 'final', text: 'sky berga resume esta página' })
  await settle()
  assert.deepEqual(f.sent, ['resume esta página'])
  assert.equal(f.state.open, true)

  // Holding the button needs no wake word, and the microphone goes back to waiting afterwards.
  f.voice.request('startVoice')
  await settle()
  assert.equal(f.starts.at(-1)?.continuous, false)
  f.state.last = 'explica esta tela'
  f.voice.request('stopVoice')
  await settle()
  assert.deepEqual(f.sent, ['resume esta página', 'explica esta tela'])
  assert.equal(f.starts.at(-1)?.continuous, true)
  f.voice.dispose()
})

test('while Skyberga works, "pare" alone pauses it, and nothing else said without the name counts', async () => {
  const f = rig()

  f.state.quick.voiceContinuous = true
  f.voice.refresh()
  await settle()
  f.say({ type: 'partial', text: 'pare' })
  f.say({ type: 'final', text: 'pare' })
  await settle()
  assert.deepEqual([f.controls, f.hurried, f.heard], [[], [], []])

  f.step('Rolando')
  assert.deepEqual(f.heard, [true])
  f.say({ type: 'partial', text: 'pare' })
  assert.deepEqual(f.hurried, ['pare'])
  for (const text of [
    'pare de rolar a página',
    'para onde vamos',
    'continua',
    'encerrar',
    'cancela',
    'limpa a tela',
    'rola para baixo',
  ])
    f.say({ type: 'final', text })
  await settle()
  assert.deepEqual([f.controls, f.ran, f.sent], [[], [], []])
  f.say({ type: 'final', text: 'É... pare.' })
  await settle()
  f.say({ type: 'final', text: 'stop' })
  await settle()
  assert.deepEqual([f.controls, f.sent], [['pause', 'pause'], []])
  f.voice.dispose()
})

test('"mais rápido" alone counts only while the page goes on scrolling', async () => {
  const f = rig()

  f.state.quick.voiceContinuous = true
  f.voice.refresh()
  await settle()
  f.step('Digitando')
  f.say({ type: 'final', text: 'mais rápido' })
  await settle()
  assert.deepEqual([f.ran, f.sent], [[], []])
  f.state.goesOn = true
  f.step('Rolando')
  f.say({ type: 'final', text: 'mais rápido' })
  await settle()
  assert.deepEqual(f.ran, ['mais rápido'])
  f.voice.dispose()
})

test('"pare" alone is only promised with the microphone open for the name, in Portuguese or English', async () => {
  const f = rig()

  f.step('Rolando')
  await settle()
  assert.equal(f.voice.hearsStop(), false)

  f.state.quick.voiceContinuous = true
  f.voice.refresh()
  await settle()
  assert.equal(f.voice.hearsStop(), true)
  for (const locale of ['es', 'fr', 'pl']) {
    f.state.locale = locale
    assert.equal(f.voice.hearsStop(), false, locale)
  }
  f.state.locale = 'en'
  assert.equal(f.voice.hearsStop(), true)

  // The person holds the button: the words are a request again.
  f.voice.request('startVoice')
  await settle()
  assert.equal(f.voice.hearsStop(), false)
  f.voice.request('cancelVoice')
  await settle()
  assert.equal(f.voice.hearsStop(), true)

  // macOS closes the microphone for a password, and it opens again a moment later.
  f.say({ type: 'error', code: 'voice_unavailable' })
  assert.equal(f.voice.hearsStop(), false)
  const tries = f.starts.length

  f.step('Clicando')
  f.step('Rolando')
  assert.equal(f.starts.length, tries)
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.equal(f.starts.length, tries + 1)
  assert.equal(f.voice.hearsStop(), true)

  f.state.live = true
  assert.equal(f.voice.hearsStop(), false)
  f.voice.refresh()
  f.state.live = false
  f.voice.refresh()
  await settle()
  f.state.paused = true
  f.voice.refresh()
  assert.equal(f.voice.hearsStop(), false)
  f.state.paused = false
  f.voice.refresh()
  f.step(null)
  assert.deepEqual(f.heard, [true, false, true, false, true, false, true, false, true, false])
  f.voice.dispose()
  assert.equal(f.activity.size, 0)
})

test('half of a long request is never acted on: it fills the box, and the panel says so', async () => {
  const f = rig()

  f.state.quick.voiceContinuous = true
  f.voice.refresh()
  await settle()
  // Without the name it is somebody's conversation: nothing is shown either.
  f.say({ type: 'final', text: 'e aí eu falei com o meu irmão', cut: true })
  await settle()
  assert.deepEqual(f.shown, [{ type: 'wake', on: true }])
  for (const said of ['Skyberga apaga tudo e depois', 'Skyberga pausar']) {
    f.shown.length = 0
    f.say({ type: 'final', text: said, cut: true })
    await settle()
    assert.deepEqual(f.shown, [
      { type: 'heard' },
      { type: 'transcript', text: said.replace('Skyberga ', '') },
      { type: 'notice', code: 'request_too_long' },
    ])
  }
  assert.deepEqual([f.ran, f.sent, f.controls], [[], [], []])
  assert.equal(f.state.open, true)

  // The next request clears the notice and goes as usual.
  f.shown.length = 0
  f.say({ type: 'final', text: 'Skyberga resume esta página' })
  await settle()
  assert.deepEqual(f.shown, [{ type: 'heard' }])
  assert.deepEqual(f.sent, ['resume esta página'])
  f.voice.dispose()
})

test('the name with no request after it is said, unless the microphone closed', async (t) => {
  const f = rig()

  f.state.quick.voiceContinuous = true
  f.voice.refresh()
  await settle()
  t.mock.timers.enable({ apis: ['setTimeout'] })
  f.shown.length = 0
  f.say({ type: 'final', text: 'Skyberga' })
  t.mock.timers.tick(5999)
  assert.deepEqual(f.shown, [{ type: 'heard' }])
  t.mock.timers.tick(1)
  assert.deepEqual(f.shown.at(-1), { type: 'notice', code: 'request_missed' })
  assert.equal(f.state.open, true)

  // Live takes the microphone, and then the session ends.
  for (const next of [{ live: true }, { live: false, session: null }]) {
    f.say({ type: 'final', text: 'Skyberga' })
    Object.assign(f.state, next)
    f.voice.refresh()
    f.shown.length = 0
    t.mock.timers.tick(20_000)
    assert.deepEqual(f.shown, [])
    f.state.live = false
    f.voice.refresh()
  }
  assert.deepEqual(f.sent, [])
  f.voice.dispose()
})

test('a take opened while the last one is still ending closes like any other', async () => {
  const f = rig()

  f.voice.request('startVoice')
  await settle()
  f.voice.request('stopVoice')
  f.voice.request('startVoice')
  await settle()
  assert.equal(f.state.open, true)
  f.voice.request('stopVoice')
  await settle()
  assert.equal(f.state.open, false)

  f.state.session = { id: 's1', pointing: true }
  f.voice.refresh()
  await settle()
  for (const pointing of [false, true]) {
    f.state.session = { id: 's1', pointing }
    f.voice.refresh()
  }
  await settle()
  assert.equal(f.state.open, true)
  f.state.live = true
  f.voice.refresh()
  assert.equal(f.state.open, false)
  f.voice.dispose()
})

test('Live, the end of the session and the setting close the microphone', async () => {
  const f = rig()

  f.state.quick.voiceContinuous = true
  for (const [close, reopen] of [
    [
      () => {
        f.state.live = true
      },
      () => {
        f.state.live = false
      },
    ],
    [
      () => {
        f.state.session = null
      },
      () => {
        f.state.session = { id: 's2', pointing: false }
      },
    ],
    [
      () => {
        f.state.quick.voiceContinuous = false
      },
      () => {
        f.state.quick.voiceContinuous = true
      },
    ],
  ] as const) {
    f.voice.refresh()
    await settle()
    assert.equal(f.state.open, true)
    close()
    f.voice.refresh()
    assert.equal(f.state.open, false)
    assert.deepEqual(f.shown.at(-1), { type: 'wake', on: false })
    reopen()
  }
  f.voice.dispose()
})

test('a password field closes the wake word for a moment; a refusal closes it until something changes', async () => {
  const f = rig()

  f.state.quick.voiceContinuous = true
  f.state.fail = 'voice_unavailable'
  f.voice.refresh()
  await settle()
  assert.equal(f.starts.length, 1)
  f.state.fail = null
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.equal(f.state.open, true)

  f.say({ type: 'error', code: 'voice_permission_denied' })
  const tried = f.starts.length

  f.voice.refresh()
  f.voice.refresh()
  await settle()
  assert.equal(f.starts.length, tried)
  f.voice.changed()
  await settle()
  assert.equal(f.starts.length, tried + 1)
  f.voice.dispose()
})

test('the words the person chose go after the name, and a change reaches the open microphone', async () => {
  const f = rig()

  f.state.quick.voiceContinuous = true
  f.voice.refresh()
  await settle()
  f.state.quick.words = ['Mexerica', 'Zé do Pão']
  f.voice.changed()
  await settle()
  assert.deepEqual(
    f.starts.map(({ hints }) => hints),
    [
      ['Skyberga', 'Berga', 'Ei Berga', 'Hey Berga'],
      ['Skyberga', 'Berga', 'Ei Berga', 'Hey Berga', 'Mexerica', 'Zé do Pão'],
    ],
  )
  assert.equal(f.state.open, true)
  f.voice.changed()
  await settle()
  assert.equal(f.starts.length, 2)
  f.voice.dispose()
})

type Final = [text: string, ...alone: number[]]

/** What a microphone open for the name does with these, one after the other. */
async function afterTheName(...finals: (Final | 'its own voice')[]) {
  const f = rig()

  f.state.result = { handled: true, ok: true, intent: 'tab' }
  f.state.quick.voiceContinuous = true
  f.voice.refresh()
  await settle()
  for (const final of finals) {
    const [text, ...alone] = final === 'its own voice' ? [''] : final

    f.say({ type: 'final', text, ...(alone.length > 0 && { alone }) })
    await settle()
  }
  f.voice.dispose()

  return {
    acted: [...f.ran, ...f.sent, ...f.controls],
    box: f.shown.flatMap((one) =>
      one.type === 'transcript' ? [one.text] : one.type === 'notice' ? [one.code] : [],
    ),
  }
}

test('a request that may have lost its “no” only fills the box, even an immediate command', async () => {
  const held: [request: string, ...finals: Final[]][] = [
    ['apaga a pasta Fotos', ['Skyberga apaga a pasta Fotos', 1]],
    ['fecha a aba', ['Ei Berga', 2], ['fecha a aba']],
    ['fecha a aba', ['Skyberga'], ['', 0], ['fecha a aba']],
    ['Música apaga esse arquivo', ['Skyberga'], ['Música apaga esse arquivo', 0]],
  ]

  for (const [request, ...finals] of held)
    assert.deepEqual(await afterTheName(...finals), { acted: [], box: [request, 'request_unsure'] })
})

test('the doubt is only about a voice right before that request', async () => {
  const goes: [acted: string, ...finals: (Final | 'its own voice')[]][] = [
    ['fecha a aba', ['', 0], ['Skyberga fecha a aba', 0, 2]],
    ['abre o Safari', ['Skyberga'], ['', 0], ['Skyberga abre o Safari']],
    ['rola para baixo', ['Skyberga'], ['', 0], 'its own voice', ['rola para baixo']],
    // With its "no" written nothing was turned around, and stopping is the safe side.
    ['não apaga a pasta Fotos', ['Skyberga não apaga a pasta Fotos', 1]],
    ['pause', ['Skyberga'], ['', 0], ['pausa']],
    ['cancel', ['Skyberga cancela', 1]],
  ]

  for (const [acted, ...finals] of goes) {
    const result = await afterTheName(...finals)

    assert.deepEqual([result.acted[0], result.box], [acted, []])
  }
})

test('with the button, a request that may have lost its “no” only fills the box too', async () => {
  const f = rig()

  f.voice.request('startVoice')
  await settle()
  f.voice.request('stopVoice')
  f.say({ type: 'final', text: 'envia o e-mail', alone: [0] })
  await settle()
  assert.deepEqual([f.ran, f.sent], [[], []])
  assert.deepEqual(
    f.shown.filter(({ type }) => type !== 'phase'),
    [
      { type: 'transcript', text: 'envia o e-mail' },
      { type: 'notice', code: 'request_unsure' },
    ],
  )
  f.voice.dispose()
})
