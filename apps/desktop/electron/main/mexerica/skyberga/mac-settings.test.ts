// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { jumpClock } from '../../../../test-fixtures/clock/jump-clock.ts'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { createMacSettings, MAC_SETTINGS, readMacSetting, VOLUME_STEPS } from './mac-settings.ts'
import { parseInstantCommand } from './instant.ts'
import { matchesProtectedApp, systemApps } from './surface-policy.ts'
import { changeSetting, undoSetting } from './undo-last.ts'
import { readWorkSteps } from './work-step.ts'

import type { MacSetting, MacSettingResult } from './mac-settings.ts'

jumpClock()

const on = new AbortController().signal

const step = (setting: string, value: string) =>
  readMacSetting({ action: 'mac_setting', setting, value })!

/** The settings of a Mac, changed and read by the same scripts as the real one. */
function mac() {
  const state: Record<MacSetting, string> = {
    dark_mode: 'false',
    dock_hidden: 'false',
    muted: 'false',
    volume: '50',
  }
  const named: [RegExp, MacSetting][] = [
    [/dark mode|AppleInterfaceStyle/u, 'dark_mode'],
    [/autohide/u, 'dock_hidden'],
    [/muted/u, 'muted'],
    [/output volume/u, 'volume'],
  ]
  const at = { now: 0, stuck: false, fails: null as object | null, writes: 0, automatic: '' }
  const asked: string[] = []
  const shown: Partial<Record<MacSetting, [string, string]>> = {
    dark_mode: ['', 'Dark'],
    dock_hidden: ['0', '1'],
  }
  const settings = createMacSettings({
    platform: 'darwin',
    now: () => at.now,
    wait: async () => {},
    async run(command) {
      const script = command.join(' ')

      if (script.includes('systemevents')) asked.push(script)
      if (script.endsWith('SwitchesAutomatically')) return at.automatic
      const [, name] = named.find(([words]) => words.test(script))!
      const to = /(?:to|muted|output volume) (true|false|\d+)$/u.exec(script)?.[1]

      if (to === undefined) return shown[name]?.[state[name] === 'true' ? 1 : 0] ?? state[name]
      if (at.fails) throw Object.assign(new Error('no'), at.fails)
      at.writes++
      if (!at.stuck) state[name] = to

      return ''
    },
  })

  return { state, settings, at, asked }
}

test('each setting is done only once it is read back, and goes back with undo', async () => {
  for (const [setting, value, shown] of [
    ['dark_mode', 'on', 'true'],
    ['dock_hidden', 'on', 'true'],
    ['muted', 'on', 'true'],
    ['volume', '30', '30'],
    ['volume', 'up', '62'],
    ['volume', 'down', '38'],
    ['volume', '100', '100'],
    ['volume', '0', '0'],
  ] as const) {
    const { state, settings, at } = mac()
    const before = { ...state }

    assert.equal(await settings.change(step(setting, value), on), 'done')
    assert.equal(state[setting], shown)
    assert.equal(await settings.undo(-Infinity, on), 'done')
    assert.deepEqual(state, before, `${setting} ${value}`)
    assert.equal(await settings.undo(-Infinity, on), null, 'only once')
    at.stuck = true
    assert.equal(await settings.change(step(setting, value), on), 'unconfirmed')
  }
})

test('what is already as asked is not changed, and leaves nothing to undo', async () => {
  const { settings, at, asked } = mac()

  assert.equal(await settings.change(step('dark_mode', 'off'), on), 'done')
  assert.equal(await settings.change(step('dock_hidden', 'off'), on), 'done')
  assert.deepEqual(asked, [], 'macOS has nothing to ask the person')
  assert.equal(await settings.change(step('volume', '50'), on), 'done')
  assert.equal(at.writes, 0)
  assert.equal(await settings.undo(-Infinity, on), null)
})

test('a new volume also turns the sound on, and undo turns it off again', async () => {
  const { state, settings } = mac()

  state.muted = 'true'
  assert.equal(await settings.change(VOLUME_STEPS.up, on), 'done')
  assert.deepEqual([state.volume, state.muted], ['62', 'false'])
  assert.equal(await settings.undo(-Infinity, on), 'done')
  assert.deepEqual([state.volume, state.muted], ['50', 'true'])
})

test('undo leaves alone what the person changed since, what is old and what came before a text', async () => {
  const { state, settings, at } = mac()

  await settings.change(step('volume', '30'), on)
  state.volume = '80'
  assert.equal(await settings.undo(-Infinity, on), 'changed')
  assert.equal(state.volume, '80')
  at.now = 1000
  await settings.change(step('dark_mode', 'on'), on)
  assert.equal(await settings.undo(2000, on), null, 'a text was written after it')
  at.now += 11 * 60_000
  assert.equal(await settings.undo(-Infinity, on), null)
  assert.equal(state.dark_mode, 'true')
  await settings.change(step('dock_hidden', 'on'), on)
  settings.clear()
  assert.equal(await settings.undo(-Infinity, on), null, 'the session is over')
})

test('a Mac that refuses, or waits for the person, is never a success', async () => {
  const { state, settings, at, asked } = mac()
  const denied = { stderr: 'Not authorized to send Apple events to System Events. (-1743)' }

  for (const [fails, dark, sound] of [
    [denied, 'protected_app', 'unconfirmed'],
    [{ killed: true }, 'macos_asks', 'unconfirmed'],
    [{}, 'unconfirmed', 'unconfirmed'],
  ] as const) {
    at.fails = fails
    asked.length = 0
    assert.equal(await settings.change(step('dark_mode', 'on'), on), dark)
    assert.equal(asked.length, 1, 'asked of macOS once, never again by itself')
    assert.equal(await settings.change(step('volume', '30'), on), sound)
    settings.clear()
  }
  assert.equal(at.writes, 0)
  at.fails = { killed: true }
  await settings.change(step('dark_mode', 'on'), on)
  assert.equal(await settings.undo(-Infinity, on), null, 'nothing was changed')
  at.fails = null
  assert.equal(
    await settings.change(step('dark_mode', 'on'), on),
    'done',
    'once the person allowed it',
  )
  assert.equal(state.dark_mode, 'true')
  const silent = createMacSettings({ platform: 'darwin', run: async () => 'missing value' })

  assert.equal(await silent.change(step('volume', '30'), on), 'not_found')
  const windows = createMacSettings({ platform: 'win32', run: () => assert.fail('only on a Mac') })

  assert.equal(await windows.change(step('dark_mode', 'on'), on), 'not_found')
})

test('the volume is read and changed only once the sound lowered for the voice is back', async () => {
  let volume = '15'
  const settings = createMacSettings({
    platform: 'darwin',
    wait: async () => {},
    soundBack: async () => {
      if (volume === '15') volume = '50'
    },
    async run(command) {
      const to = /set volume output volume (\d+)$/u.exec(command.join(' '))?.[1]

      if (to) volume = to

      return command.join(' ').includes('muted') ? 'false' : volume
    },
  })

  assert.equal(await settings.change(VOLUME_STEPS.up, on), 'done')
  assert.equal(volume, '62')
  assert.equal(await settings.undo(-Infinity, on), 'done')
  assert.equal(volume, '50')
})

test('once the person pauses or stops, nothing waiting its turn changes the Mac', async () => {
  const session = new AbortController()
  const { state, settings, at } = mac()

  await settings.change(step('volume', '30'), on)
  const waiting = [
    settings.change(step('dark_mode', 'on'), session.signal),
    settings.change(step('volume', '90'), session.signal),
    settings.undo(-Infinity, session.signal),
  ]

  session.abort()
  assert.deepEqual(await Promise.all(waiting), ['live_paused', 'live_paused', 'paused'])
  assert.equal(await settings.change(step('dark_mode', 'on'), null), 'live_paused')
  assert.deepEqual([state.dark_mode, state.volume, at.writes], ['false', '30', 1])
  assert.equal(await settings.undo(-Infinity, on), 'done', 'what was left can still go back')
  assert.equal(state.volume, '50')
})

test('two changes at once do not read each other halfway', async () => {
  const { state, settings } = mac()

  await Promise.all([settings.change(VOLUME_STEPS.up, on), settings.change(VOLUME_STEPS.up, on)])
  assert.equal(state.volume, '74')
  await settings.undo(-Infinity, on)
  await settings.undo(-Infinity, on)
  assert.equal(state.volume, '50')
})

test('only what is on the list, with a value that fits, is ever read', () => {
  for (const [setting, value] of [
    ['dark_mode', 'true'],
    ['dark_mode', 'auto'],
    ['volume', '101'],
    ['volume', '-1'],
    ['volume', '30\n'],
    ['volume', '5" & (do shell script "id") & "'],
    ['brightness', '50'],
    ['password', 'on'],
    ['toString', 'on'],
  ] as const)
    assert.equal(step(setting, value), null, `${setting} ${value}`)
  const muted = { action: 'mac_setting', setting: 'muted', value: 'on' }

  assert.equal(readMacSetting({ ...muted, to: 'x' }), null)
  assert.equal(readMacSetting({ ...muted, value: ['on'] }), null)
  assert.equal(readWorkSteps([muted])?.[0]?.ends, null)
  assert.equal(readWorkSteps([{ ...muted, ends: 'send' }]), null)
  assert.deepEqual(MAC_SETTINGS, ['dark_mode', 'dock_hidden', 'muted', 'volume'])
})

test('the same settings by words alone, and nothing that only looks like one', () => {
  for (const [words, setting, value] of [
    ['Modo escuro', 'dark_mode', 'on'],
    ['por favor, liga o modo claro', 'dark_mode', 'off'],
    ['switch to dark mode', 'dark_mode', 'on'],
    ['esconde o Dock', 'dock_hidden', 'on'],
    ['show the dock', 'dock_hidden', 'off'],
    ['volume em 30', 'volume', '30'],
    ['coloca o volume em 30%', 'volume', '30'],
    ['set the volume to 100', 'volume', '100'],
  ] as const)
    assert.deepEqual(parseInstantCommand(words), { kind: 'setting', step: step(setting, value) })
  for (const words of [
    'volume em 300',
    'modo escuro no Chrome',
    'não esconde o dock',
    'aumenta o brilho',
    'liga o não perturbe',
    'desliga o wifi',
    'aparência automática',
  ])
    assert.notEqual(parseInstantCommand(words)?.kind, 'setting', words)
})

test('the bar hears why a setting did not change, and what undo did', async () => {
  const { state, settings, at } = mac()
  const text = { last: () => -Infinity }

  assert.equal(await undoSetting(settings, text, on), null)
  assert.deepEqual(await changeSetting(settings, step('dark_mode', 'on'), on), { ok: true })
  assert.deepEqual(await undoSetting(settings, text, on), {
    ok: true,
    notice: 'quick_setting_undone',
  })
  await settings.change(step('volume', '30'), on)
  state.volume = '90'
  assert.deepEqual(await undoSetting(settings, text, on), {
    ok: false,
    error: 'quick_setting_changed',
  })
  at.stuck = true
  const told = async () => (await changeSetting(settings, step('dark_mode', 'on'), on)).error

  assert.equal(await told(), 'quick_setting_unsure')
  at.fails = { stderr: '(-1743)' }
  assert.equal(await told(), 'quick_setting_denied')
  at.fails = { killed: true }
  assert.equal(await told(), 'quick_setting_asks')
  Object.assign(at, { fails: null, stuck: false, automatic: '1' })
  assert.deepEqual(await changeSetting(settings, step('dark_mode', 'on'), on), {
    ok: true,
    notice: 'quick_setting_for_now',
  })
})

test('System Settings itself stays out of reach', () => {
  const app = { bundleId: 'com.apple.systempreferences', appName: 'System Settings' }

  assert.ok(matchesProtectedApp(systemApps, app as never))
})

test('while macOS asks the person, or after it refused, no later step of the list runs', async () => {
  const list = [step('dark_mode', 'on'), { action: 'keys', keys: 'return' }]
  const run = async (setting?: MacSettingResult) => {
    const mac = fakeMac()

    mac.setting = setting
    mac.front = 'Safari'
    const { controller, steps } = await fakeSession(mac)

    steps.start(controller.grant()!, 'turn', 'work', readWorkSteps(list)!)
    await new Promise<void>((done) => {
      steps.subscribe(({ status }) => status !== 'running' && done())
    })

    return [steps.current()?.steps.map(({ status, reason }) => reason ?? status), mac.acted]
  }

  assert.deepEqual(await run('macos_asks'), [['macos_asks'], []])
  assert.deepEqual(await run('protected_app'), [['protected_app'], []])
  const [steps, acted] = await run('done_for_now')

  assert.equal(steps?.[0], 'done')
  assert.deepEqual(acted, ['Safari:return'])
})
