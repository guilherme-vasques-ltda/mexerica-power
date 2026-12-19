import assert from 'node:assert/strict'
import { test } from 'node:test'

import { MUSE_RATE, pcmWav } from './muse-wav.ts'

test('a take becomes a mono 16-bit PCM WAV at 16 kHz, the only audio Muse reads', () => {
  const wav = pcmWav(new Float32Array([0, 1, -1, 2, -2, 0.5]))
  const view = new DataView(wav.buffer)
  const tag = (at: number) => String.fromCharCode(...wav.subarray(at, at + 4))

  assert.equal(tag(0), 'RIFF')
  assert.equal(tag(8), 'WAVE')
  assert.equal(tag(12), 'fmt ')
  assert.equal(view.getUint16(20, true), 1)
  assert.equal(view.getUint16(22, true), 1)
  assert.equal(MUSE_RATE, 16_000)
  assert.equal(view.getUint32(24, true), 16_000)
  assert.equal(view.getUint32(28, true), 32_000)
  assert.equal(view.getUint16(34, true), 16)
  assert.equal(tag(36), 'data')
  assert.equal(view.getUint32(40, true), 12)
  assert.equal(wav.byteLength, 56)
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5].map((i) => view.getInt16(44 + i * 2, true)),
    [0, 32_767, -32_768, 32_767, -32_768, 16_383],
  )
})

test("ten minutes, Muse's longest take, fit the server's 25 MiB upload limit at this rate", () => {
  const tenMinutes = 44 + 600 * MUSE_RATE * 2

  assert.ok(tenMinutes <= 25 * 1024 * 1024)
  assert.equal(tenMinutes, 19_200_044)
})
