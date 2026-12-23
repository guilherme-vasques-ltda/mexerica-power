// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LIVE_FRAME_GATE } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { LiveAudioFacts, LiveSnapshot } from '../../../../../../packages/skyberga/src/v1.4.ts'
import { createLiveVideo, liveFrameChanged } from './live-video.ts'
import { makeLiveSnapshot } from './live-snapshot.ts'
import type { MaskedFrame } from './live-video.ts'

test('the 256×160 FrameGate suppresses unchanged images and throttles changed images to one fps', async () => {
  const scope = { sessionId: 'test', generation: 1 } as const
  const config = {
    provider: 'openai_realtime',
    credentialSource: 'cloud',
    voiceEnabled: false,
    videoEnabled: true,
    maxFps: 1,
  } as const
  let current: LiveAudioFacts | null = {
    ...scope,
    provider: config.provider,
    credentialSource: config.credentialSource,
    consent: true,
    capture: { systemForbidden: false, userForbidden: false, secureInput: false, tapActive: true },
  }
  let now = 0
  let change = 0
  let count = 0
  let captured = 0
  let blockDuringCapture = false
  let last: MaskedFrame | undefined
  const snapshot = (): LiveSnapshot =>
    makeLiveSnapshot(
      scope,
      count,
      config,
      {
        connecting: false,
        muted: false,
        speaking: false,
        pause: null,
      },
      { framesSent: count, lastBargeInMs: 0 },
    )
  const video = createLiveVideo(
    snapshot,
    () => current,
    async () => {
      captured++
      if (blockDuringCapture) current = null
      last = {
        grid: new Uint8Array(LIVE_FRAME_GATE.width * LIVE_FRAME_GATE.height * 4).fill(change),
        picture: Uint8Array.of(42),
      }

      return last
    },
    (picture) => picture[0] === 42,
    () => {
      count++
    },
    () => now,
  )
  const signal = new AbortController().signal

  await video.tick(signal)
  assert.equal(count, 1)
  assert.equal(last?.grid.length, 256 * 160 * 4)
  change = 200
  now = 999
  await video.tick(signal)
  assert.equal(captured, 1)
  now = 1000
  await video.tick(signal)
  assert.equal(count, 2)
  now = 2000
  await video.tick(signal)
  assert.equal(count, 2)
  blockDuringCapture = true
  change = 55
  await video.tick(signal)
  assert.equal(count, 2)
  assert.equal(last?.picture[0], 0)
  assert.ok(last?.grid.every((pixel) => pixel === 0))
  video.clear()
})

/** A white 1280×800 window with one painted area, averaged down to the gate's cells. */
function windowGrid(
  area?: { x: number; y: number; width: number; height: number },
  color = [255, 255, 255],
  covered = 1,
) {
  const { width, height } = LIVE_FRAME_GATE
  const cellWidth = 1280 / width
  const cellHeight = 800 / height
  const grid = new Uint8Array(width * height * 4).fill(255)

  if (!area) return grid
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const across =
        Math.min(area.x + area.width, (x + 1) * cellWidth) - Math.max(area.x, x * cellWidth)
      const down =
        Math.min(area.y + area.height, (y + 1) * cellHeight) - Math.max(area.y, y * cellHeight)
      const share = (Math.max(0, across) * Math.max(0, down) * covered) / (cellWidth * cellHeight)

      for (let channel = 0; channel < 3; channel++)
        grid[(y * width + x) * 4 + channel] = Math.round(255 - (255 - color[channel]!) * share)
    }

  return grid
}

test('a small change on the screen reaches Live, and a still one does not', () => {
  const before = windowGrid()
  const blue = [0, 122, 255]
  const cases = {
    'a ticked checkbox': windowGrid({ x: 303, y: 402, width: 20, height: 20 }, blue),
    'one typed line': windowGrid({ x: 203, y: 302, width: 300, height: 16 }, [0, 0, 0], 0.4),
    'a new button': windowGrid({ x: 600, y: 500, width: 120, height: 40 }, blue),
    'an open menu': windowGrid({ x: 100, y: 40, width: 250, height: 350 }, [240, 240, 240]),
    'a dialog': windowGrid({ x: 390, y: 250, width: 500, height: 300 }, [235, 235, 235]),
    'another page': windowGrid({ x: 0, y: 0, width: 1280, height: 800 }, [200, 200, 200]),
  }

  for (const [name, after] of Object.entries(cases))
    assert.equal(liveFrameChanged(before, after), true, name)
  assert.equal(liveFrameChanged(before, windowGrid()), false)
  const cursor = windowGrid({ x: 303, y: 402, width: 2, height: 20 }, [0, 0, 0])

  assert.equal(liveFrameChanged(before, cursor), false, 'a blinking text cursor')
  assert.equal(
    liveFrameChanged(
      before,
      before.map((value) => value - 3),
    ),
    false,
    'noise',
  )
})
