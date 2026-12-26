import assert from 'node:assert/strict'
import { test } from 'node:test'

import { mixAudio } from './mix.ts'

import type { SoundCue } from './mix.ts'

const hz = 48_000
const cue: SoundCue = { id: 'key', inicio: 0, corte: 0, duracao: 1, ganho: 1, ataque: 0, cauda: 0 }
const files = new Map([
  ['key', new Blob(['0'])],
  ['voice', new Blob(['1'])],
])

async function render(
  seconds: number,
  cuts: SoundCue[],
  clips: Float32Array[][],
  allowShort = false,
) {
  const decoded: number[] = []

  class Offline {
    constructor(_channels: number, _frames: number, rate: number) {
      assert.equal(rate, hz)
    }

    decodeAudioData(bytes: ArrayBuffer) {
      const i = Number(new TextDecoder().decode(bytes))
      const clip = clips[i]

      decoded.push(i)

      return Promise.resolve({
        numberOfChannels: clip.length,
        length: clip[0].length,
        getChannelData: (n: number) => clip[n],
      })
    }
  }

  Object.assign(globalThis, { OfflineAudioContext: Offline })
  try {
    const blob = await mixAudio(seconds, cuts, files, new Set(['voice']), allowShort)
    const view = new DataView(await blob.arrayBuffer())
    const sample = (frame: number, channel = 0) =>
      view.getInt16(44 + frame * 4 + channel * 2, true) / 32767

    return { decoded, view, sample, blob }
  } finally {
    Reflect.deleteProperty(globalThis, 'OfflineAudioContext')
  }
}

test('repeated cuts decode once and preserve stereo offsets and reversed source timing', async () => {
  const cuts = [
    { ...cue, inicio: 1 / hz, corte: 1 / hz, duracao: 2 / hz },
    { ...cue, inicio: 3 / hz, corte: 1 / hz, duracao: 2 / hz, reverso: true },
  ]
  const clip = new Float32Array([0, 0.25, 0.5, 0.75])
  const { decoded, view, sample, blob } = await render(6 / hz, cuts, [[clip, clip.map((x) => -x)]])

  assert.deepEqual(decoded, [0])
  assert.equal(blob.type, 'audio/wav')
  assert.equal(view.getUint16(22, true), 2)
  assert.equal(view.getUint32(24, true), hz)
  assert.equal(view.getUint32(28, true), hz * 4)
  assert.equal(view.getUint16(32, true), 4)
  assert.equal(view.getUint16(34, true), 16)
  assert.equal(view.getUint32(40, true), 24)
  assert.equal(view.byteLength, 68)
  for (const [i, value] of [0, 0.25, 0.5, 0.5, 0.25, 0].entries()) {
    assert.ok(Math.abs(sample(i) - value) < 0.0001)
    assert.ok(Math.abs(sample(i, 1) + value) < 0.0001)
  }
})

test('the bed dips under voiced audio, keeps silent pauses clear and returns smoothly', async () => {
  const clip = new Float32Array(hz).fill(0.2)
  const voice = new Float32Array(hz).fill(0.25, hz / 4, (hz * 3) / 4)
  const { sample } = await render(
    1,
    [cue, { ...cue, id: 'voice', pan: 1 }],
    [[clip, clip], [voice]],
  )

  assert.ok(Math.abs(sample(0) - 0.2) < 0.0001)
  assert.ok(sample(hz / 4) < sample(0))
  assert.ok(sample(hz / 4) > sample(hz / 2))
  assert.ok(Math.abs(sample(hz / 2) - 0.2 * 0.41) < 0.0001)
  assert.ok(Math.abs(sample(hz / 2, 1) - sample(hz / 2) - 0.25) < 0.0001)
  assert.equal(sample(0), sample(hz - 1))
})

test('fade and pan are applied before a shared peak trim, preserving stereo balance', async () => {
  const clip = new Float32Array(11).fill(1)
  const base = { ...cue, duracao: 11 / hz, ataque: 2 / hz, cauda: 2 / hz }
  const { sample } = await render(
    11 / hz,
    [
      { ...base, pan: -1, ganho: 2 },
      { ...base, pan: 1 },
    ],
    [[clip]],
  )

  assert.equal(sample(0), 0)
  assert.ok(Math.abs(sample(1) - 0.405) < 0.0001)
  assert.ok(Math.abs(sample(2) - 0.81) < 0.0001)
  assert.ok(Math.abs(sample(2, 1) - 0.405) < 0.0001)
  assert.equal(sample(9), sample(1))
  assert.equal(sample(10), 0)
})

test('invalid, missing and oversized cues fail before invoking a decoder', async () => {
  for (const patch of [
    { id: 'unknown' },
    { inicio: 0.1 },
    { ganho: -1 },
    { corte: Number.NaN },
    { duracao: 0 },
    { ataque: -1 },
    { cauda: Number.POSITIVE_INFINITY },
    { pan: 1.1 },
  ]) {
    await assert.rejects(mixAudio(1, [{ ...cue, ...patch }], files, new Set()), RangeError)
  }
  await assert.rejects(mixAudio(31, [cue], files, new Set()), RangeError)
  await assert.rejects(mixAudio(1, Array<SoundCue>(257).fill(cue), files, new Set()), RangeError)
})

test('a source that is much shorter than its declared cut cannot silently leave a gap', async () => {
  await assert.rejects(render(1, [cue], [[new Float32Array(100)]]), RangeError)
})

test('the launch template accepts a short local effect without shortening the video', async () => {
  const signal = new Float32Array(4800).fill(0.4)
  const { sample, view } = await render(1, [cue], [[signal, signal]], true)

  assert.ok(sample(4500) > 0.35)
  assert.equal(sample(6000), 0)
  assert.equal(view.getUint32(40, true), hz * 4)
})
