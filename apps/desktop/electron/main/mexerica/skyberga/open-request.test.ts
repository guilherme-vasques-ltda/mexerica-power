// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// "Open X" from the words to the result, typed and spoken, with only the Mac replaced.
import assert from 'node:assert/strict'
import test from 'node:test'

import { createPanelVoice } from './panel-voice.ts'
import { createQuickApps } from './quick-app.ts'
import { createQuickHostHooks } from './quick-host.ts'

import type { PanelVoiceUpdate } from './host-wire.ts'
import type { AsrEngine, AsrEvent } from './voice/asr.ts'

const disk: Record<string, readonly [bundleId: string, shown: string]> = {
  'Safari.app': ['com.apple.Safari', 'Safari'],
  'Google Chrome.app': ['com.google.Chrome', 'Google Chrome'],
  'Notes.app': ['com.apple.Notes', 'Notas'],
  'Calendar.app': ['com.apple.iCal', 'Calendário'],
  'Reminders.app': ['com.apple.reminders', 'Lembretes'],
}
const entryOf = (path: string) => path.split('/').find((part) => part.endsWith('.app')) ?? ''

function desktop() {
  const opened: string[] = []
  const grant = { sessionId: 's1', generation: 1, mode: 'act' }
  const core = {
    values: () => ({ enabled: true, quick: { enabled: true, instant: true }, userApps: [] }),
    active: () => grant,
    current: () => true,
    controller: { grant: () => grant, snapshot: () => ({ state: 'idle' }) },
    runtime: {
      checkCapture: () => ({
        kind: 'allowed',
        surface: { windowId: 1, appPid: 7, identity: 'fixture-window' },
      }),
    },
  }
  const hooks = createQuickHostHooks(
    core as unknown as Parameters<typeof createQuickHostHooks>[0],
    async () => ({ openExternal: async (url: string) => void opened.push(url) }),
    createQuickApps({
      platform: 'darwin',
      protectedApps: () => [],
      folders: ['/Applications'],
      list: async () => Object.keys(disk),
      run: async (file, args) => {
        if (file === '/usr/bin/osascript')
          return JSON.stringify(args.slice(4).map((path) => disk[entryOf(path)]?.[1]))
        if (file === '/usr/bin/plutil') return disk[entryOf(String(args.at(-1)))]?.[0] ?? ''
        opened.push(String(args[1]))

        return ''
      },
    }),
    'darwin',
  )

  return { hooks, opened }
}

/** Says one sentence with the button held, or after the wake word. */
async function speak(text: string, wake: boolean) {
  const { hooks, opened } = desktop()
  const listeners = new Set<(event: AsrEvent) => void>()
  const shown: PanelVoiceUpdate[] = []
  const sent: string[] = []
  const say = (event: AsrEvent) => listeners.forEach((listener) => listener(event))
  const asr: AsrEngine = {
    id: 'fake',
    onEvent: (listener) => {
      listeners.add(listener)

      return () => void listeners.delete(listener)
    },
    start: async () => {
      say({ type: 'ready' })

      return true
    },
    stop: async () => {},
    cancel: () => {},
  }
  const voice = createPanelVoice({
    asr,
    settings: () => ({
      quick: { enabled: true, voiceLocal: true, voiceContinuous: wake, wakeWord: 'skyberga' },
      listenWhilePointing: false,
    }),
    session: () => ({ id: 's1', pointing: false }),
    liveOn: () => false,
    microphone: { granted: () => true, ask: async () => true },
    control: () => {},
    instant: hooks.onQuickText,
    send: (words) => void sent.push(words),
    show: (update) => void shown.push(update),
    used: () => {},
    locale: () => 'pt-BR',
  })
  const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

  if (wake) voice.refresh()
  else voice.request('startVoice')
  await settle()
  say({ type: 'final', text: wake ? `Skyberga, ${text}` : text })
  await settle()
  voice.dispose()

  return {
    opened,
    sent,
    written: shown.flatMap((update) => (update.type === 'transcript' ? [update.text] : [])),
    notices: shown.filter((update) => update.type === 'notice'),
  }
}

const opens = [
  ['abre o Safari', 'com.apple.Safari'],
  ['abre as notas', 'com.apple.Notes'],
  ['abre os lembretes', 'com.apple.reminders'],
  ['abre o calendário', 'com.apple.iCal'],
  ['abre o calendario', 'com.apple.iCal'],
  ['abre o Chrome', 'com.google.Chrome'],
  ['Abra o YouTube.', 'https://www.youtube.com/'],
  ['abre o YouTube', 'https://www.youtube.com/'],
  ['open Notes', 'com.apple.Notes'],
  ['open the calendar', 'com.apple.iCal'],
  ['open Chrome', 'com.google.Chrome'],
  ['open YouTube', 'https://www.youtube.com/'],
] as const

const forTheModel = [
  'abre 3 abas',
  'abre as notas e escreve comprar leite',
  'abre a planilha de gastos',
  'abre o aplicativo que não existe',
  'open 3 tabs',
  'open Notes and write buy milk',
  'open the expenses sheet',
] as const

test('typed: opens the app or the site the person named', async () => {
  for (const [text, target] of opens) {
    const { hooks, opened } = desktop()
    const result = await hooks.onQuickText(text)

    assert.ok(result.handled && result.ok, text)
    assert.deepEqual(opened, [target], text)
  }
})

test('typed: what is not an app or a site goes whole to the model', async () => {
  for (const text of forTheModel) {
    const { hooks, opened } = desktop()

    assert.deepEqual(await hooks.onQuickText(text), { handled: false }, text)
    assert.deepEqual(opened, [], text)
  }
})

test('spoken: opens the same things, with the button and with the wake word', async () => {
  for (const wake of [false, true])
    for (const [text, target] of opens) {
      const { opened, sent, written, notices } = await speak(text, wake)

      assert.deepEqual(
        { opened, sent, written, notices },
        { opened: [target], sent: [], written: [], notices: [] },
        text,
      )
    }
})

test('spoken: the rest is kept whole, with no "not found" notice', async () => {
  for (const text of forTheModel) {
    const held = await speak(text, false)

    assert.deepEqual([held.written, held.sent, held.opened, held.notices], [[text], [], [], []])
    const called = await speak(text, true)

    assert.deepEqual(
      [called.sent, called.written, called.opened, called.notices],
      [[text], [], [], []],
    )
  }
})
