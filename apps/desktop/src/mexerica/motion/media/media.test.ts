import assert from 'node:assert/strict'
import { test } from 'node:test'

import { motionEffects } from './effects.ts'
import { recordMotion, saveMotion } from './index.ts'

const noop = () => {
  /* No frame is expected before cancellation. */
}

test('a cancelled or invalid reel never starts the recorder', async () => {
  const controller = new AbortController()

  for (const seconds of [0, 1.5, 31, Number.NaN]) {
    await assert.rejects(recordMotion(noop, seconds, null, noop, controller.signal), RangeError)
  }
  controller.abort()
  await assert.rejects(recordMotion(noop, 8, null, noop, controller.signal), { name: 'AbortError' })
})

test('cancelling during capture releases the recorder and every track', async () => {
  const controller = new AbortController()
  let recorderStopped = false
  let trackStopped = false
  const track = {
    stop: () => {
      trackStopped = true
    },
  }
  const canvas = {
    captureStream: () => ({ getVideoTracks: () => [track], getTracks: () => [track] }),
  }

  class Recorder {
    static readonly isTypeSupported = (type: string) => type.startsWith('video/webm')
    state = 'inactive'

    start() {
      this.state = 'recording'
    }

    stop() {
      recorderStopped = true
    }
  }

  Object.assign(globalThis, { MediaRecorder: Recorder, document: { createElement: () => canvas } })
  try {
    await assert.rejects(
      recordMotion(noop, 8, null, () => controller.abort(), controller.signal),
      { name: 'AbortError' },
    )
    assert.equal(recorderStopped, true)
    assert.equal(trackStopped, true)
  } finally {
    Reflect.deleteProperty(globalThis, 'MediaRecorder')
    Reflect.deleteProperty(globalThis, 'document')
  }
})

test('a missing or unsupported export cannot trigger a download', async () => {
  await assert.rejects(saveMotion(new Blob([], { type: 'video/mp4' }), 'empty.mp4'))
  await assert.rejects(saveMotion(new Blob(['test'], { type: 'text/html' }), 'other.mp4'))
})

test('GOMO generates its effects offline at the requested duration and follows the scene cuts', async () => {
  for (const seconds of [4, 8, 30]) {
    const wav = motionEffects(seconds)
    const bytes = await wav.arrayBuffer()
    const rate = new DataView(bytes).getUint32(24, true)
    const samples = new Int16Array(bytes, 44)

    assert.equal(wav.type, 'audio/wav')
    assert.equal(rate, 24000)
    assert.equal(samples.length, rate * seconds)
    assert.ok(samples.every((value) => Math.abs(value) < 32767))
    for (const frame of [7, 15, 54, 70, 90, 98, 126, 163, 179, 192]) {
      const start = Math.round((samples.length * frame) / 240)

      assert.ok(samples.subarray(start, start + rate / 50).some((value) => Math.abs(value) > 500))
    }
  }
  assert.throws(() => motionEffects(31), RangeError)
})
