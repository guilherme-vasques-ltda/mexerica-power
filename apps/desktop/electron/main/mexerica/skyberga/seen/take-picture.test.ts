import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createSeenPictures } from './pictures.ts'
import { createTakePicture } from './take-picture.ts'

import type { AxSnapshot } from '../ax-resolver.ts'
import type { Sample } from '../surface-look.ts'

const windowFrame = { x: 0, y: 0, width: 800, height: 600 }
const grant = {
  userId: 'fixture-owner',
  conversationId: 'fixture-chat',
  deviceId: 'fixture-mac',
  sessionId: 'fixture-session',
  generation: 1,
  mode: 'act' as 'act' | 'background',
}
const surface = { windowId: 1, appPid: 7, identity: 'window' }
const snapshot = (label = 'Directions'): AxSnapshot => ({
  snapshot_id: 'read',
  pid: 7,
  window_id: 1,
  frontmost: true,
  observedAt: 0,
  surfaceIdentity: 'window',
  windowFrame,
  displayId: '1',
  scale: 2,
  appName: 'Maps',
  bundleId: 'com.apple.Maps',
  windowTitle: 'Maps',
  nodes: [
    {
      index: 1,
      parent_index: null,
      depth: 0,
      role: 'AXButton',
      label,
      frame: windowFrame,
      element_token: 'token',
    },
  ],
})
const seen: Sample = {
  ...surface,
  appName: 'Maps',
  bundleId: 'com.apple.Maps',
  windowTitle: 'Maps',
  category: 'ordinary',
  focused: true,
  startTime: '1:0',
  windowFrame,
}

function rig(
  changes: { reads?: AxSnapshot[]; moved?: boolean; fits?: boolean; away?: () => boolean } = {},
) {
  const reads = changes.reads ?? [snapshot(), snapshot()]
  const bytes = new Uint8Array([1, 2, 3])
  const pictures = createSeenPictures()
  let captures = 0
  const take = createTakePicture({
    pictures,
    checkCapture: () => ({ kind: 'allowed', surface }),
    away: changes.away ?? (() => false),
    snapshot: async () => reads.shift() ?? null,
    look: async () => seen,
    capture: async (at, _signal, authorize) => {
      captures++
      const now = changes.moved ? { ...at, windowFrame: { ...windowFrame, x: 40 } } : at

      return authorize(now) ? bytes : null
    },
    shrink: () => (changes.fits === false ? null : { data: 'small', width: 80, height: 60 }),
  })

  return { take, bytes, pictures, captures: () => captures }
}
const signal = () => new AbortController().signal

test('a window that stayed the same gives a picture with a number', async () => {
  const { take, pictures } = rig()
  const taken = await take(grant, 'turn', signal())

  assert.deepEqual(taken?.image, { data: 'small', width: 80, height: 60 })
  assert.deepEqual(pictures.spend(taken?.id, { x: 500, y: 500 }, grant, 'turn')?.point, {
    x: 400,
    y: 300,
  })
})

test('what changed while the picture was taken leaves none, and nothing in memory', async () => {
  for (const changes of [{ reads: [snapshot(), snapshot('Pay')] }, { fits: false }]) {
    const { take, bytes } = rig(changes)

    assert.equal(await take(grant, 'turn', signal()), null)
    assert.deepEqual([...bytes], [0, 0, 0])
  }
  assert.equal(await rig({ moved: true }).take(grant, 'turn', signal()), null)
})

test('outside Act, or where a secret may show, nothing is captured', async () => {
  const behind = rig()

  assert.equal(await behind.take({ ...grant, mode: 'background' }, 'turn', signal()), null)
  assert.equal(behind.captures(), 0)
  const cut = rig({ reads: [{ ...snapshot(), cut: true }] })

  assert.equal(await cut.take(grant, 'turn', signal()), null)
  assert.equal(cut.captures(), 0)
})

test('a screen locked before or while the picture is taken leaves none', async () => {
  const before = rig({ away: () => true })

  assert.equal(await before.take(grant, 'turn', signal()), null)
  assert.equal(before.captures(), 0)
  let reads = 0
  const during = rig({ away: () => reads++ > 0 })

  assert.equal(await during.take(grant, 'turn', signal()), null)
  assert.deepEqual([...during.bytes], [0, 0, 0])
})

test('the memory in use that a browser adds to the name of a tab is not another page', async () => {
  const edge = (tab: string, page = 'Board'): AxSnapshot => ({
    ...snapshot(),
    appName: 'Microsoft Edge',
    bundleId: 'com.microsoft.edgemac',
    windowTitle: 'Board',
    site: 'https://board.test',
    nodes: [
      { role: 'AXWindow', label: 'Board' },
      { role: 'AXRadioButton', label: tab },
      { role: 'AXWebArea', label: page },
    ].map((node, index) => ({
      ...node,
      index,
      parent_index: index ? 0 : null,
      depth: index ? 1 : 0,
      frame: windowFrame,
      element_token: `token:${String(index)}`,
    })),
  })
  const small = rig({ reads: [edge('Board - 16,6 MB'), edge('Board - 17,9 MB')] })
  const other = rig({ reads: [edge('Board'), edge('Board', 'Pay')] })

  assert.ok(await small.take(grant, 'turn', signal()))
  assert.equal(await other.take(grant, 'turn', signal()), null)
})
