import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import type { TestContext } from 'node:test'

import { skybergaFixtures } from '../../../../../../packages/skyberga/src/fixtures.ts'
import { POINT_PROBLEMS } from '../../../../../../packages/skyberga/src/bar.ts'

import { isBarUpdate, isPanelRequest } from './host-wire.ts'
import { InputGuard } from './input-guard.ts'
import { aimedArea, createSingleCapture } from './point-capture.ts'
import { createPointing } from './pointing.ts'
import { readPointing } from './pointing-wire.ts'
import { SkybergaSessionController } from './session-controller.ts'

import type { SessionCommand } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { PointAim } from './pointing-wire.ts'
import type { Sample } from './surface-look.ts'

const owner = { deviceId: 'desk', userId: 'person', conversationId: 'chat' }
const surface = { windowId: 32, appPid: 21, identity: 'window' }
const pickedWindow = { windowId: surface.windowId, appPid: surface.appPid }
const { selection } = skybergaFixtures.confirming_crop
const bar = {
  step: null,
  needs: null,
  hold: false,
  missed: false,
  job: null,
  ending: null,
  halt: 'stopped',
  live: null,
  hearsStop: false,
  notch: null,
  home: true,
}
const sample = (front: typeof surface): Sample => ({
  ...front,
  ...{ appName: 'Finder', bundleId: 'com.apple.finder', windowTitle: 'Docs', startTime: '1:1' },
  ...{ category: 'ordinary', focused: true },
  windowFrame: { x: 0, y: 0, width: 800, height: 600 },
})
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const settle = () => delay(5)

test('a Windows pick belongs to its own generation and cannot move to a different window', async () => {
  const scope = { sessionId: 's', generation: 2 }
  const message = { ...scope, gesture: 'pick', at: { x: 600, y: 300 }, picked: 'old' }
  const pick = readPointing(message, scope)

  assert.equal(pick?.current, true)
  assert.equal(readPointing(message, { ...scope, generation: 3 })?.current, false)
  assert.equal(readPointing({ ...message, picked: '' }, scope), null)
  const capture = createSingleCapture({
    currentGrant: () => ({ ...scope, ...owner, mode: 'show' }),
    cursor: () => assert.fail('no fallback'),
    metadata: () => assert.fail('no metadata'),
    locate: () => assert.fail('no search in a replacement window'),
    look: () => assert.fail('no look'),
    checkCapture: () => assert.fail('no capture'),
    capture: () => assert.fail('no pixels'),
  })

  assert.equal(
    await capture(
      { id: 'chat', name: 'Skyberga' },
      new AbortController().signal,
      surface,
      pick?.aim,
    ),
    null,
  )
})

/** The real controller and the real reader of the helper, with the helper's own frames. */
async function rig(t: TestContext, { taken = true, mode = 'act' as 'act' | 'show' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'pointing-'))
  const pipe = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
  })
  const set = {
    taken,
    sends: true,
    accessibility: true,
    screen: true,
    own: false,
    allowed: true,
    secureInput: false,
    front: surface as typeof surface | null,
  }
  const aims: (PointAim | undefined)[] = []
  let looks = 0
  let lookDelay: Promise<void> | undefined
  let during: (() => void) | undefined
  let readied = 0
  const asked: string[] = []
  const sent: Record<string, unknown>[] = []
  const controller = new SkybergaSessionController({
    enabled: () => true,
    blockingReason: () => null,
    captureGate: () =>
      set.front ? { kind: 'allowed', surface: set.front } : { kind: 'comm_error' },
    actionGate: () => ({ kind: 'allowed' }) as never,
    observe: async () => null,
    dispatch: async () => 'not_dispatched',
    interrupt: async () => true,
    startMode: () => mode,
    previewLost: () => pointing.previewLost(),
    confirmCrop() {
      if (!set.sends) throw new Error('offline')
    },
    capturePointing: async (to, _signal, _surface, aim) => {
      aims.push(aim)
      const { taken } = set

      during?.()
      const createdAt = Date.now()

      return taken
        ? {
            selection: {
              ...selection,
              windowId: surface.windowId,
              appPid: surface.appPid,
              recipientName: to.name,
              createdAt,
            },
            bytes: Buffer.from([1]),
          }
        : null
    },
  })
  const pointing = createPointing({
    controller,
    state: () => controller.snapshot(owner)?.state,
    guard: () => guard,
    permissions: async () => ({ accessibility: set.accessibility, screen: set.screen }),
    ask: (permission) => asked.push(permission),
    surface: () => ({ windowFrame: { x: 0, y: 0, width: 800, height: 600 } }),
    look: async () => {
      looks++
      const front = set.front
      const delay = lookDelay

      lookDelay = undefined
      if (delay) await delay

      return front && sample(front)
    },
    ready: () => {
      readied++
    },
    own: () => set.own,
    allowed: () => set.allowed,
    seen: join(dir, 'seen'),
    changed() {},
  })
  const guard = new InputGuard(pipe, { onEvent() {}, onPointing: pointing.onPointing })
  const send = (payload: object) => pipe.stdout.write(JSON.stringify(payload) + '\n')

  pipe.stdin.on('data', (line) => {
    const message = JSON.parse(String(line)) as Record<string, unknown>

    sent.push(message)
    if (message.op === 'aim') send({ kind: 'ack', id: message.id, ok: true })
  })
  send({ kind: 'health', tapActive: true, secureInput: false, human: false })
  controller.subscribe((snapshot) => guard.update(snapshot))
  await controller.command(owner, { type: 'start', conversationId: owner.conversationId })
  controller.setPointingRecipient({ id: owner.conversationId, name: 'Chat' })
  t.after(async () => {
    pointing.close()
    guard.close()
    await controller.shutdown()
    rmSync(dir, { recursive: true })
  })

  return {
    set,
    aims,
    asked,
    sent,
    dir,
    pointing,
    looks: () => looks,
    holdLook() {
      let finish!: () => void

      lookDelay = new Promise<void>((resolve) => {
        finish = resolve
      })

      return finish
    },
    /** Happens once, while the next picture is being taken. */
    during(change: () => void) {
      during = () => {
        during = undefined
        change()
      }
    },
    readied: () => readied,
    preview: (ref: string) => controller.readCropPreview(owner, ref),
    now: () => controller.snapshot(owner)!,
    command: (command: SessionCommand) => controller.command(owner, command),
    answer(confirmed: boolean) {
      const { sessionId, generation, selection } = controller.snapshot(owner)!

      return controller.command(owner, {
        type: 'confirmPointingCrop',
        sessionId,
        generation,
        selectionId: selection!.selectionId,
        confirmed,
      })
    },
    async helper(gesture: string, more = {}) {
      const { sessionId, generation } = controller.grant()!

      send({ kind: 'gesture', gesture, sessionId, generation, ...more })
      await settle()
    },
  }
}

test('the keys and a click take what was clicked, in the same instant or after a hold', async (t) => {
  const r = await rig(t)
  const { sessionId, generation } = r.now()

  // A quick click: both frames leave the helper before it hears that pointing began.
  void r.helper('begin')
  await r.helper('pick', { sessionId, generation, at: { x: 40, y: 50 } })
  assert.equal(r.now().state, 'confirming_crop')
  assert.deepEqual(r.aims, [{ x: 40, y: 50 }])
  assert.deepEqual(r.pointing.help(), { problem: null, lesson: false })
})

test('a system prompt interrupting the first preview discards it and leaves the next click ready', async (t) => {
  for (const front of [null, { ...surface, windowId: 33 }]) {
    const r = await rig(t)

    await r.helper('begin')
    await r.helper('pick', { at: { x: 40, y: 50 } })
    const ref = r.now().selection!.cropPreviewRef

    r.set.front = front
    assert.equal(r.preview(ref), null)
    assert.equal(r.now().state, 'idle')
    assert.equal(r.now().mode, 'act')
    assert.equal(r.now().selection, null)
    assert.equal(r.pointing.help().problem, 'failed')
    r.set.front = surface
    assert.equal(r.preview(ref), null)
    await r.helper('begin')
    await r.helper('pick', { at: { x: 40, y: 50 } })
    assert.equal(r.now().state, 'confirming_crop')
    assert.equal(r.pointing.help().problem, null)
    assert.deepEqual(r.preview(r.now().selection!.cropPreviewRef), Uint8Array.of(1))
  }
})

test('an interrupted preview keeps a prior pause and the mode chosen before pointing', async (t) => {
  const r = await rig(t)
  const { sessionId, generation } = r.now()

  await r.command({ type: 'pause', sessionId, generation })
  await r.helper('begin')
  await r.helper('pick', { at: { x: 40, y: 50 } })
  r.set.front = null
  assert.equal(r.preview(r.now().selection!.cropPreviewRef), null)
  assert.equal(r.now().state, 'paused_human')
  assert.equal(r.now().mode, 'act')
})

test('a drag takes the area, and letting go of the keys takes what is under the pointer', async (t) => {
  const area = { x: 10, y: 20, width: 90, height: 60 }
  const drag = await rig(t)

  await drag.helper('begin')
  assert.equal(drag.now().state, 'pointing')
  await drag.helper('drag', { region: area, window: pickedWindow })
  assert.deepEqual(drag.now().dragRegion, area)
  await drag.helper('pick', { region: area, window: pickedWindow })
  assert.deepEqual(drag.aims, [{ ...area, window: pickedWindow }])
  const held = await rig(t)

  await held.helper('begin')
  await held.helper('end')
  assert.deepEqual(held.aims, [undefined])
  assert.equal(held.now().state, 'confirming_crop')
})

test('a drag is drawn at once however many moves arrive, and never waits for the window', async (t) => {
  const r = await rig(t)

  await r.helper('begin')
  const before = r.looks()

  for (let width = 20; width < 80; width++) {
    const region = { x: 10, y: 20, width, height: 60 }

    r.pointing.onPointing('drag', r.now(), { ...region, window: pickedWindow })
    assert.deepEqual(r.now().dragRegion, region)
  }
  assert.equal(r.looks(), before)
  assert.equal(r.readied(), 1)
  r.set.front = null
  r.pointing.onPointing('cancel', r.now())
  assert.equal(r.now().dragRegion, undefined)
})

test('a held region cannot capture a replacement window or pick a new one without an address', async (t) => {
  const region = { x: 100, y: 100, width: 80, height: 70 }

  for (const window of [pickedWindow, undefined]) {
    const r = await rig(t)

    await r.helper('begin')
    await r.helper('drag', { region, window: pickedWindow })
    assert.deepEqual(r.now().dragRegion, region)
    r.set.front = { ...surface, windowId: surface.windowId + 1 }
    await r.helper('pick', { region, window })
    // A region waits for the pressed window as long as a window may take to come to the front.
    if (window) await delay(1_150)
    assert.deepEqual(r.aims, [])
    assert.equal(r.now().state, 'idle')
  }
})

test('a fast region uses its pressed window without waiting for a drag update or matching its title', async (t) => {
  const r = await rig(t)
  const region = { x: 100, y: 100, width: 80, height: 70 }

  await r.helper('begin')
  r.set.front = { ...surface, identity: 'same-window-new-title' }
  await r.helper('pick', { region, window: pickedWindow })
  assert.deepEqual(r.aims, [{ ...region, window: pickedWindow }])
  assert.equal(r.now().state, 'confirming_crop')
})

test('a press with no window under it says why nothing was taken', async (t) => {
  const r = await rig(t)

  await r.helper('begin')
  await r.helper('miss')
  assert.deepEqual(r.aims, [])
  assert.equal(r.now().state, 'idle')
  assert.equal(r.pointing.help().problem, 'failed')
})

test('a drag begun on a window behind waits for that window to come to the front', async (t) => {
  const r = await rig(t)
  const region = { x: 100, y: 100, width: 80, height: 70 }

  r.set.front = { ...surface, windowId: surface.windowId + 1 }
  await r.helper('begin')
  await r.helper('pick', { region, window: pickedWindow })
  assert.deepEqual(r.aims, [])
  r.set.front = surface
  await delay(150)
  assert.deepEqual(r.aims, [{ ...region, window: pickedWindow }])
  assert.equal(r.now().state, 'confirming_crop')
})

test('a new click is allowed to select an exposed window that was not previously frontmost', async (t) => {
  const r = await rig(t)
  const at = { x: 80, y: 80 }

  r.set.front = { ...surface, windowId: surface.windowId + 1 }
  await r.helper('begin')
  r.set.front = surface
  await r.helper('pick', { at, window: pickedWindow })
  assert.deepEqual(r.aims, [{ ...at, window: pickedWindow }])
  assert.equal(r.now().state, 'confirming_crop')
})

test('a late look cannot replace the next gesture after two cancels', async (t) => {
  const r = await rig(t)
  const finish = r.holdLook()
  const region = { x: 100, y: 100, width: 80, height: 70 }
  const window = { ...pickedWindow, windowId: pickedWindow.windowId + 1 }

  await r.helper('begin')
  await r.helper('cancel')
  await r.helper('cancel')
  r.set.front = { ...surface, ...window }
  await r.helper('begin')
  await r.helper('drag', { region, window })
  assert.deepEqual(r.now().dragRegion, region)
  finish()
  await settle()
  assert.deepEqual(r.now().dragRegion, region)
  assert.deepEqual(r.aims, [])
})

test('after the crop is answered it goes on in the mode it was, with nothing to press', async (t) => {
  for (const confirmed of [true, false]) {
    const r = await rig(t)

    await r.helper('begin')
    await r.helper('pick', { at: { x: 40, y: 50 } })
    await r.answer(confirmed)
    assert.equal(r.now().state, 'idle')
    assert.equal(r.now().mode, 'act')
  }
})

test('a crop that could not be sent says so, and leaves the session in the mode it was', async (t) => {
  const r = await rig(t)

  r.set.sends = false
  await r.helper('begin')
  await r.helper('pick', { at: { x: 40, y: 50 } })
  assert.deepEqual(await r.answer(true), { ok: false, error: 'comm_error' })
  assert.equal(r.now().state, 'idle')
  assert.equal(r.now().mode, 'act')
})

test('pointing while paused stays paused, in the mode it was', async (t) => {
  const r = await rig(t)
  const { sessionId, generation } = r.now()

  await r.command({ type: 'pause', sessionId, generation })
  await r.helper('begin')
  await r.helper('pick', { at: { x: 40, y: 50 } })
  await r.answer(false)
  assert.equal(r.now().state, 'paused_human')
  assert.equal(r.now().mode, 'act')
})

test('the button points with no key, and Esc goes back to the mode it was in', async (t) => {
  const r = await rig(t)

  r.pointing.ask('start')
  await settle()
  assert.equal(r.now().state, 'pointing')
  assert.ok(r.sent.some(({ op }) => op === 'aim'))
  await r.helper('cancel')
  assert.equal(r.now().state, 'idle')
  assert.equal(r.now().mode, 'act')
})

test('a try that fails for an instant is made again, once, with nothing to click', async (t) => {
  const r = await rig(t, { taken: false })
  const { aims, set } = r
  const push = aims.push.bind(aims)

  aims.push = (...next) => {
    set.taken = aims.length > 0

    return push(...next)
  }
  await r.helper('begin')
  await r.helper('pick', { at: { x: 40, y: 50 } })
  assert.equal(aims.length, 2)
  assert.equal(r.now().state, 'confirming_crop')
  assert.equal(r.pointing.help().problem, null)
  const never = await rig(t, { taken: false })

  await never.helper('begin')
  await never.helper('pick', { at: { x: 40, y: 50 } })
  assert.equal(never.aims.length, 2)
  assert.equal(never.pointing.help().problem, 'failed')
})

test('only the same window, in the same gesture, is tried again', async (t) => {
  const other = await rig(t, { taken: false })

  await other.helper('begin')
  other.during(() => {
    other.set.front = { ...surface, windowId: 33, appPid: 22 }
    other.set.taken = true
  })
  await other.helper('pick', { at: { x: 40, y: 50 } })
  assert.equal(other.aims.length, 1)
  assert.equal(other.now().state, 'idle')
  assert.equal(other.pointing.help().problem, 'failed')
  const again = await rig(t, { taken: false })

  await again.helper('begin')
  again.during(() => {
    again.set.taken = true
    again.pointing.onPointing('cancel', again.now())
    again.pointing.onPointing('begin', again.now())
  })
  await again.helper('pick', { at: { x: 40, y: 50 } })
  assert.equal(again.aims.length, 1)
  assert.equal(again.now().state, 'pointing', 'the new gesture still waits for its own click')
  assert.equal(again.pointing.help().problem, null)
})

test('nothing taken always says why, and leaves pointing', async (t) => {
  for (const [change, problem] of [
    [{ accessibility: false }, 'accessibility'],
    [{ screen: false }, 'screen'],
    [{ own: true }, 'own_app'],
    [{ allowed: false }, 'protected'],
    [{}, 'failed'],
  ] as const) {
    const r = await rig(t, { taken: false })

    Object.assign(r.set, change)
    await r.helper('begin')
    await r.helper('pick', { at: { x: 40, y: 50 } })
    assert.equal(r.pointing.help().problem, problem)
    assert.equal(r.now().state, 'idle')
  }
})

test('a missing permission is said when the session opens, asked once, and gone when allowed', async (t) => {
  const r = await rig(t)

  r.set.accessibility = false
  r.pointing.open()
  await settle()
  assert.equal(r.pointing.help().problem, 'accessibility')
  assert.deepEqual(r.asked, [], 'nothing opens by itself')
  r.pointing.ask('fix')
  assert.deepEqual(r.asked, ['accessibility'])
  r.set.accessibility = true
  await new Promise((resolve) => setTimeout(resolve, 1_600))
  assert.equal(r.pointing.help().problem, null)
})

test('the example shows the first time only, also after closing and opening again', async (t) => {
  const r = await rig(t)

  r.pointing.open()
  assert.equal(r.pointing.help().lesson, true)
  await r.helper('begin')
  await r.helper('pick', { at: { x: 40, y: 50 } })
  assert.equal(r.pointing.help().lesson, false)
  r.pointing.close()
  r.pointing.open()
  assert.equal(r.pointing.help().lesson, false)
  assert.ok(existsSync(join(r.dir, 'seen')))
})

test('a click on nothing in particular takes what is around it, inside the window', () => {
  const window = { x: 100, y: 100, width: 600, height: 400 }

  assert.deepEqual(aimedArea({ x: 110, y: 120 }, window), {
    x: 100,
    y: 100,
    width: 190,
    height: 130,
  })
  assert.equal(aimedArea({ x: 5000, y: 120 }, window), null)
  // A line of text against the edge of the window keeps the least height a crop can have.
  const line = { x: 120, width: 200, height: 16 }

  assert.deepEqual(aimedArea({ ...line, y: 92 }, window), { ...line, y: 100 })
  assert.deepEqual(aimedArea({ ...line, y: 494 }, window), { ...line, y: 484 })
  assert.equal(aimedArea({ ...line, y: 500 }, window), null)
  // A window thinner than that has no crop to give, and never one that passes its edge.
  assert.equal(aimedArea({ ...line, y: 0 }, { ...window, y: 0, height: 12 }), null)
})

test('the panel and main accept what they say to each other about pointing', () => {
  for (const problem of [null, ...POINT_PROBLEMS])
    assert.ok(isBarUpdate({ ...bar, point: { problem, lesson: true } }))
  assert.ok(isBarUpdate(bar))
  assert.ok(!isBarUpdate({ ...bar, point: { problem: 'other', lesson: true } }))
  for (const act of ['start', 'fix', 'seen']) assert.ok(isPanelRequest({ type: 'point', act }))
  assert.ok(!isPanelRequest({ type: 'point', act: 'run' }))
})
