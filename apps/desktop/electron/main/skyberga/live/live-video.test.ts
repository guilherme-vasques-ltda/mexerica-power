// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LIVE_FRAME_GATE } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { LiveAudioFacts, LiveSnapshot } from '../../../../../../packages/skyberga/src/v1.4.ts'
import { createLiveVideo } from './live-video.ts'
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
