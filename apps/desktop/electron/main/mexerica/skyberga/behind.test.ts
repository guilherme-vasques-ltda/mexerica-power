// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createBehind } from './behind.ts'
import { readWorkSteps } from './work-step.ts'

import type { Deps } from './live-actions.ts'
import type { Surface } from './safety-gate.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'

const app = (appPid: number, bundleId: string, appName: string) => ({
  ...{ appPid, bundleId, appName, windowId: appPid * 10, windowTitle: appName },
  ...{ identity: 'id-' + bundleId, category: 'ordinary' as const, startTime: '1:1' },
  windowFrame: { x: 0, y: 0, width: 800, height: 600 },
})
const NOTES = app(1, 'com.apple.Notes', 'Notes')
const EDITOR = app(2, 'com.apple.TextEdit', 'TextEdit')
const CHROME = app(3, 'com.google.Chrome', 'Google Chrome')
const APPS = [NOTES, EDITOR, CHROME]

function rig(mode: SkybergaGrant['mode'] = 'background', platform: NodeJS.Platform = 'darwin') {
  const grant = { sessionId: 's', mode } as SkybergaGrant
  const seen = {
    off: false,
    front: EDITOR,
    shown: APPS,
    raised: [] as string[],
    sent: [] as unknown[],
  }
  const windowOf = (bundleId: string) => {
    const found = seen.shown.find((one) => one.bundleId === bundleId)

    return found ? { ...found, focused: seen.front === found } : null
  }
  const surface = () => windowOf(seen.front.bundleId)
  const resolve = async (name: string) => {
    const found = APPS.find((one) => one.appName === name || one.bundleId === name)

    return found
      ? { name: found.appName, bundleId: found.bundleId, sensitive: false, ownApp: false }
      : null
  }
  const checkCapture = (_: SkybergaGrant, given?: Surface | null, behind = false) => {
    const window = given === undefined ? surface() : given

    return window && (window.focused || behind)
      ? { kind: 'allowed' as const, surface: window }
      : { kind: 'comm_error' as const, status: 503 as const }
  }
  const deps = {
    platform,
    current: () => true,
    checkCapture: (given) => checkCapture(given),
    checkOpen: () => ({ kind: 'allowed' }),
    checkKey: (_, __, { appPid }) =>
      appPid === seen.front.appPid ? { kind: 'allowed' } : { kind: 'policy_denied', status: 403 },
    surface,
    focus: () => ({ role: 'AXTextArea' }),
    page: () => null,
    trace: async () => String(seen.sent.length),
    written: async () => null,
    waited: async () => false,
    sendWindow: async (_, input, { appPid, behind }) => {
      if (behind && seen.off) return 'refused'
      seen.sent.push([input.action, appPid, behind === true])

      return 'sent'
    },
    apps: {
      ...{ resolve, resolveBundle: resolve, running: async () => true },
      open: async ({ bundleId }) => {
        seen.raised.push(bundleId)
        seen.shown = APPS
        seen.front = APPS.find((one) => one.bundleId === bundleId)!
      },
    },
    openExternal: async () => {},
    moveFile: async () => 'done',
  } as Deps
  const behind = createBehind(
    {
      screenAllowed: () => true,
      appsAllowed: () => true,
      controller: { grant: () => grant },
      runtime: {
        checkCapture,
        checkKey: (
          given: SkybergaGrant,
          _: string,
          target: object,
          ...rest: [Surface, boolean]
        ) => {
          const admitted = checkCapture(given, ...rest)

          return admitted.kind === 'allowed' &&
            admitted.surface.appPid === (target as Surface).appPid
            ? { kind: 'allowed' }
            : { kind: 'policy_denied', status: 403 }
        },
      },
      driver: { windowOf, focus: () => ({ role: 'AXTextArea' }), metadata: () => null },
    } as unknown as Parameters<typeof createBehind>[0],
    deps,
  )
  const signal = AbortSignal.timeout(20_000)

  behind.turn('one')

  return {
    ...{ seen, behind, grant },
    place: () => {
      const admitted = behind.checkCapture(grant)

      return admitted.kind === 'allowed' ? admitted.surface.appPid : admitted.kind
    },
    direct: (step: Parameters<typeof behind.direct>[0]) => behind.direct(step, grant, signal),
    reach: (step: object) => behind.reach(readWorkSteps([step])![0]!, grant, signal),
  }
}
const toNotes = { action: 'switch_app', app: 'Notes' } as const

test('in the background a button and a menu are used with the app left behind', async () => {
  const r = rig()

  assert.equal((await r.direct(toNotes)).ok, true)
  assert.equal(r.place(), 1)
  assert.equal(await r.reach({ action: 'click', role: 'AXButton', label: 'New' }), true)
  assert.equal((await r.direct({ action: 'menu', menu: 'File > New Note' })).ok, true)
  assert.deepEqual(r.seen.sent, [['menu', 1, true]])
  assert.deepEqual(r.seen.raised, [])
  assert.equal(r.seen.front, EDITOR)
})

test('what does not work behind yet brings the app to the front first', async () => {
  for (const [role, action] of [
    ['AXPopUpButton', 'click'],
    ['AXButton', 'right_click'],
    ['AXButton', 'double_click'],
  ]) {
    const r = rig()

    await r.direct(toNotes)
    assert.equal(await r.reach({ action, role, label: 'x' }), true)
    assert.deepEqual(r.seen.raised, ['com.apple.Notes'], role + action)
  }
  const r = rig()

  await r.direct(toNotes)
  await r.direct({ action: 'keys', keys: 'cmd+n' })
  assert.deepEqual(r.seen.raised, ['com.apple.Notes'])
  assert.deepEqual(r.seen.sent, [['live_keys', 1, false]])
})

test('a file moves on the disk with no app brought to the front', async () => {
  const r = rig()

  await r.direct(toNotes)
  const move = { action: 'move_file', from: 'Desktop/a.txt', to: 'Documents/a.txt' } as const

  assert.equal((await r.direct(move)).ok, true)
  assert.deepEqual(r.seen.raised, [])
  assert.equal(r.place(), 1)
})

test('an item the app turns off while it is behind is chosen in front, once', async () => {
  const r = rig()

  await r.direct(toNotes)
  r.seen.off = true
  assert.equal((await r.direct({ action: 'menu', menu: 'View > As List' })).ok, true)
  assert.deepEqual(r.seen.raised, ['com.apple.Notes'])
  assert.deepEqual(r.seen.sent, [['menu', 1, false]])
})

test('a browser, Act and other systems come to the front as before', async () => {
  const browser = rig()

  await browser.direct({ action: 'switch_app', app: 'Google Chrome' })
  assert.deepEqual(browser.seen.raised, ['com.google.Chrome'])
  for (const r of [rig('act'), rig('background', 'win32')]) {
    await r.direct(toNotes)
    assert.deepEqual(r.seen.raised, ['com.apple.Notes'])
  }
})

test('an app with no window to use comes to the front', async () => {
  const r = rig()

  r.seen.shown = [EDITOR]
  await r.direct(toNotes)
  assert.deepEqual(r.seen.raised, ['com.apple.Notes'])
})

test('a window that is gone never leaves the step to the window in front', async () => {
  const r = rig()

  await r.direct(toNotes)
  r.seen.shown = [EDITOR]
  assert.equal(r.place(), 'comm_error')
})

test('another request goes back to the window in front', async () => {
  const r = rig()

  await r.direct(toNotes)
  r.behind.turn('one')
  assert.equal(r.place(), 1)
  r.behind.turn('two')
  assert.equal(r.place(), 2)
})
