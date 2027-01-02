import assert from 'node:assert/strict'
import { test } from 'node:test'

import { pictureArea } from './picture-area.ts'
import { createSeenPictures } from './pictures.ts'

import type { AxSnapshot } from '../ax-resolver.ts'

const windowFrame = { x: 100, y: 50, width: 800, height: 600 }
const node = (index: number, role: string, label = '', frame = windowFrame) => ({
  index,
  parent_index: null,
  depth: 0,
  role,
  label,
  frame,
  element_token: `token:${String(index)}`,
})
const snapshot = (changes: Partial<AxSnapshot> = {}): AxSnapshot => ({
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
  nodes: [node(1, 'AXButton', 'Directions')],
  ...changes,
})
const chrome = { appName: 'Google Chrome', bundleId: 'com.google.Chrome' }

test('an app gives its window and a browser only its page', () => {
  assert.deepEqual(pictureArea(snapshot()), windowFrame)
  const page = { x: 90, y: 140, width: 900, height: 700 }

  assert.deepEqual(
    pictureArea(
      snapshot({
        ...chrome,
        nodes: [node(1, 'AXButton', 'Reload'), node(2, 'AXWebArea', '', page)],
      }),
    ),
    { x: 100, y: 140, width: 800, height: 510 },
  )
  assert.equal(pictureArea(snapshot(chrome)), null)
})

test('no picture of what may hold a secret, a payment or another computer', () => {
  const refused: Partial<AxSnapshot>[] = [
    { cut: true },
    { frontmost: false },
    { bundleId: undefined },
    { nodes: [] },
    { nodes: [node(1, 'AXSecureTextField')] },
    { nodes: [node(1, 'AXTextField', 'Card number')] },
    { nodes: [node(1, 'AXStaticText', 'Total: $50.00')] },
    { nodes: [node(1, 'AXTextField', 'Código de verificação')] },
    { nodes: [node(1, 'AXCheckBox', 'Não sou um robô')] },
    { windowTitle: 'Nubank' },
    { bundleId: 'com.microsoft.rdc.macos' },
    { bundleId: 'com.parallels.desktop.console' },
  ]

  for (const changes of refused)
    assert.equal(pictureArea(snapshot(changes)), null, JSON.stringify(changes))
})

const grant = {
  userId: 'fixture-owner',
  conversationId: 'fixture-chat',
  deviceId: 'fixture-mac',
  sessionId: 'fixture-session',
  generation: 1,
  mode: 'act' as const,
}
const picture = () => ({
  grant,
  turnId: 'turn',
  content: 'content',
  area: windowFrame,
  bytes: new Uint8Array([1, 2, 3]),
})

test('a picture is good for one click, in its own request, for 30 seconds', () => {
  let clock = 0
  const pictures = createSeenPictures(() => clock)
  const middle = { x: 500, y: 500 }
  const first = pictures.keep(picture())

  assert.equal(pictures.spend('another', middle, grant, 'turn'), null)
  assert.deepEqual(pictures.spend(first, middle, grant, 'turn')?.point, { x: 500, y: 350 })
  assert.equal(pictures.spend(first, middle, grant, 'turn'), null)

  assert.equal(pictures.spend(pictures.keep(picture()), middle, grant, 'later'), null)
  const paused = { ...grant, generation: 2 }

  assert.equal(pictures.spend(pictures.keep(picture()), middle, paused, 'turn'), null)
  const late = pictures.keep(picture())

  clock = 30_000
  assert.equal(pictures.spend(late, middle, grant, 'turn'), null)
})

test('a place outside the picture spends it and clicks nothing', () => {
  const pictures = createSeenPictures()

  for (const at of [
    { x: -1, y: 0 },
    { x: 0, y: 1001 },
    { x: 1.5, y: 0 },
    { x: '5', y: 0 },
  ]) {
    const id = pictures.keep(picture())

    assert.equal(pictures.spend(id, at, grant, 'turn'), null)
    assert.equal(pictures.spend(id, { x: 1, y: 1 }, grant, 'turn'), null)
  }
  const corner = pictures.spend(pictures.keep(picture()), { x: 1000, y: 1000 }, grant, 'turn')

  assert.deepEqual(corner?.point, { x: 899, y: 649 })
})

test('a picture let go is wiped', () => {
  const pictures = createSeenPictures()
  const one = picture()
  const id = pictures.keep(one)

  pictures.drop()
  assert.deepEqual([...one.bytes], [0, 0, 0])
  assert.equal(pictures.spend(id, { x: 1, y: 1 }, grant, 'turn'), null)
})

test('whoever keeps a copy of the picture lets go of it with it', () => {
  const pictures = createSeenPictures()
  let told = 0

  pictures.onDrop(() => {
    told++
  })
  pictures.drop()
  assert.equal(told, 1)
})
