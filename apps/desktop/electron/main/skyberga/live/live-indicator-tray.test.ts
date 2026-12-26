// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mock, test } from 'node:test'

import { createV14Fixtures, FIXTURE_NOW } from '../../../../../../packages/skyberga/src/fixtures.ts'

import type { LiveSnapshot } from '../../../../../../packages/skyberga/src/v1.4.ts'

type Item = { label?: string; enabled?: boolean; click?: () => void }
const trays: FakeTray[] = []

class FakeTray {
  title = ''
  tip = ''
  menu: Item[] = []
  destroyed = false
  constructor() {
    trays.push(this)
  }
  setTitle(title: string) {
    this.title = title
  }
  setToolTip(tip: string) {
    this.tip = tip
  }
  setContextMenu(menu: Item[]) {
    this.menu = menu
  }
  destroy() {
    this.destroyed = true
  }
}
const power = new EventEmitter()

mock.module('electron', {
  namedExports: {
    Tray: FakeTray,
    nativeImage: { createEmpty: () => ({}) },
    Menu: { buildFromTemplate: (items: Item[]) => items },
    powerMonitor: power,
  },
})
Object.defineProperty(process, 'platform', { value: 'darwin' })
const { installLiveIndicator } = await import('./live-indicator-tray.ts')
const { snapshots } = createV14Fixtures(FIXTURE_NOW)

function liveDouble() {
  const listeners = new Set<(snapshot: LiveSnapshot) => void>()
  let current: LiveSnapshot | null = null
  const commands: unknown[] = []

  return {
    commands,
    emit(snapshot: LiveSnapshot) {
      current = snapshot
      for (const listener of listeners) listener(snapshot)
    },
    live: {
      subscribe(listener: (snapshot: LiveSnapshot) => void) {
        listeners.add(listener)

        return () => listeners.delete(listener)
      },
      snapshot: () => current,
      command(command: unknown) {
        commands.push(command)

        return Promise.resolve({ ok: false, error: 'live_policy_denied' } as const)
      },
    },
  }
}

test('the menu bar item lives exactly while something is on the air, and Stop stops Live', () => {
  const double = liveDouble()
  const off = installLiveIndicator(double.live, () => 'pt-BR')

  double.emit(snapshots.connecting)
  assert.equal(trays.length, 0, 'nothing is sent while connecting, so nothing is shown')
  double.emit(snapshots.listening)
  const tray = trays.at(-1)!

  assert.match(tray.title, /^● AO VIVO /)
  assert.match(tray.tip, /Gemini Live/)
  const stop = tray.menu.at(-1)!

  assert.equal(stop.label, 'Parar o Live')
  stop.click?.()
  assert.deepEqual(double.commands, [
    {
      sessionId: snapshots.listening.sessionId,
      generation: snapshots.listening.generation,
      type: 'stopLive',
    },
  ])
  double.emit(snapshots.protected_app)
  assert.equal(tray.destroyed, true, 'a pause hides it at once')
  off()
})

test('the menu bar item gives way to the bar and comes back without it', () => {
  const double = liveDouble()
  let bar = true
  const before = trays.length
  const off = installLiveIndicator(
    double.live,
    () => 'en',
    () => bar,
  )

  double.emit(snapshots.listening)
  assert.equal(trays.length, before, 'the bar already shows it')
  bar = false
  double.emit(snapshots.listening)
  assert.equal(trays.length, before + 1)
  bar = true
  double.emit(snapshots.listening)
  assert.equal(trays.at(-1)!.destroyed, true)
  off()
})

test('locking the screen or sleeping the Mac stops Live, and disposing removes everything', () => {
  const double = liveDouble()
  const off = installLiveIndicator(double.live, () => 'en')

  double.emit(snapshots.listening)
  power.emit('lock-screen')
  power.emit('suspend')
  assert.equal(double.commands.length, 2)
  const tray = trays.at(-1)!

  off()
  assert.equal(tray.destroyed, true)
  power.emit('lock-screen')
  assert.equal(double.commands.length, 2)
})

test('Windows stops instead of sending without the bar, on lock or on suspend', (t) => {
  Object.defineProperty(process, 'platform', { value: 'win32' })
  t.after(() => Object.defineProperty(process, 'platform', { value: 'darwin' }))
  const double = liveDouble()
  let visible = true
  const before = trays.length
  const off = installLiveIndicator(
    double.live,
    () => 'en',
    () => visible,
  )

  double.emit(snapshots.listening)
  assert.equal(double.commands.length, 0)
  visible = false
  double.emit(snapshots.listening)
  power.emit('lock-screen')
  power.emit('suspend')
  off()
  power.emit('suspend')
  assert.equal(double.commands.length, 3)
  assert.equal(trays.length, before)
})
