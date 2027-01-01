// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// "Open X" from the words to the result, typed and spoken, with only the Mac replaced.
import assert from 'node:assert/strict'
import test from 'node:test'

import { createLiveDirect } from './live-actions.ts'
import { createPanelVoice } from './panel-voice.ts'
import { createQuickApps } from './quick-app.ts'
import { createQuickHostHooks } from './quick-host.ts'
import { SafetyGate } from './safety-gate.ts'

import type { PanelVoiceUpdate } from './host-wire.ts'
import type { Surface } from './safety-gate.ts'
import type { AsrEngine, AsrEvent } from './voice/asr.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'

const disk: Record<string, readonly [bundleId: string, shown: string]> = {
  'Safari.app': ['com.apple.Safari', 'Safari'],
  'Google Chrome.app': ['com.google.Chrome', 'Google Chrome'],
  'Notes.app': ['com.apple.Notes', 'Notas'],
  'Calendar.app': ['com.apple.iCal', 'Calendário'],
  'Reminders.app': ['com.apple.reminders', 'Lembretes'],
}
const ordinary: Surface = {
  bundleId: 'com.apple.TextEdit',
  appName: 'TextEdit',
  windowTitle: 'Untitled',
  identity: 'fixture-window',
  category: 'ordinary',
  windowId: 1,
  appPid: 7,
  focused: true,
}
const entryOf = (path: string) => path.split('/').find((part) => part.endsWith('.app')) ?? ''

/** The Mac behind both ways of asking, with the real rules for opening. Starts with no window. */
function desktop(front: Surface | null = null) {
  const opened: string[] = []
  const grant: SkybergaGrant = {
    sessionId: 's1',
    generation: 1,
    mode: 'act',
    userId: 'u',
    deviceId: 'd',
    conversationId: 'c',
  }
  let surface = front
  const show = (bundleId: string) => {
    opened.push(bundleId)
    surface = { ...ordinary, bundleId, appName: bundleId }
  }
  const gate = new SafetyGate({
    enabled: () => true,
    currentGrant: () => grant,
    surface: () => surface,
    health: () => ({ tapActive: true, secureInput: false, human: false }),
    userForbiddenApps: () => [],
    browserAllowed: () => false,
    browserPage: () => null,
    hadSurfaceRead: () => false,
    consumeExecApproval: () => false,
  })
  const apps = createQuickApps({
    platform: 'darwin',
    protectedApps: () => [],
    folders: ['/Applications'],
    list: async () => Object.keys(disk),
    run: async (file, args) => {
      if (file === '/usr/bin/osascript')
        return JSON.stringify(args.slice(4).map((path) => disk[entryOf(path)]?.[1]))
      if (file === '/usr/bin/plutil') return disk[entryOf(String(args.at(-1)))]?.[0] ?? ''
      show(String(args[1]))

      return ''
    },
  })
  const openExternal = async (url: string) => show(url)
  const core = {
    values: () => ({ enabled: true, quick: { enabled: true, instant: true }, userApps: [] }),
    active: () => grant,
    current: () => true,
    controller: { grant: () => grant, snapshot: () => ({ state: 'idle' }) },
    driver: { probe: async () => surface },
    runtime: { checkOpen: (of: SkybergaGrant) => gate.open(of) },
  }
  const hooks = createQuickHostHooks(
    core as unknown as Parameters<typeof createQuickHostHooks>[0],
    async () => ({ openExternal }),
    apps,
    'darwin',
  )

  const live = createLiveDirect({
    platform: 'darwin',
    moveFile: async () => assert.fail('opening moves no file'),
    current: () => true,
    checkCapture: (of) => gate.capture(of),
    checkOpen: (of) => gate.open(of),
    checkKey: () => assert.fail('opening presses no key'),
    surface: () => surface,
    focus: () => assert.fail('opening reads no control'),
    page: () => null,
    trace: async () => assert.fail('opening reads no window'),
    written: async () => null,
    waited: async () => assert.fail('opening sends no key to the window'),
    sendWindow: async () => assert.fail('opening sends nothing to a window'),
    apps,
    openExternal,
  })

  return {
    hooks,
    opened,
    live: (app: string) => live({ action: 'open_app', app }, grant, new AbortController().signal),
  }
}

/** Says one sentence holding the button and letting go, or after the wake word. */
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
    stop: async () => say({ type: 'final', text }),
    cancel: () => {},
  }
  const voice = createPanelVoice({
    asr,
    settings: () => ({
      quick: {
        enabled: true,
        voiceLocal: true,
        voiceContinuous: wake,
        quietMusic: true,
        wakeWord: 'skyberga',
        words: [],
      },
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
    work: {
      activity: () => ({ step: null, needs: null, hold: false, missed: false, job: null }),
      paused: () => false,
      onActivity: () => () => {},
    },
    locale: () => 'pt-BR',
  })
  const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

  if (wake) voice.refresh()
  else voice.request('startVoice')
  await settle()
  if (wake) say({ type: 'final', text: `Skyberga, ${text}` })
  else voice.request('stopVoice')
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
    for (const wake of [false, true]) {
      const { sent, written, opened, notices } = await speak(text, wake)

      assert.deepEqual([sent, written, opened, notices], [[text], [], [], []])
    }
  }
})

test('panel and Live find the same app and open it from an empty desk', async () => {
  for (const [text, name, bundleId] of [
    ['abre o Chrome', 'Chrome', 'com.google.Chrome'],
    ['abre as notas', 'notas', 'com.apple.Notes'],
    ['open the calendar', 'calendar', 'com.apple.iCal'],
  ] as const) {
    const panel = desktop(null)
    const live = desktop(null)

    assert.deepEqual(await panel.hooks.onQuickText(text), {
      handled: true,
      ok: true,
      intent: 'open_app',
    })
    assert.equal(await live.live(name), 'done')
    assert.deepEqual([panel.opened, live.opened], [[bundleId], [bundleId]], text)
  }
})

test('a protected window in front does not keep another app from opening, from the panel or from Live', async () => {
  const vault = { ...ordinary, bundleId: 'com.1password.1password', appName: '1Password' }
  const panel = desktop(vault)
  const live = desktop(vault)
  const asked = await panel.hooks.onQuickText('abre o Chrome')

  assert.ok(asked.handled && asked.ok)
  assert.equal(await live.live('Chrome'), 'done')
  assert.deepEqual([panel.opened.length, live.opened.length], [1, 1])
})
