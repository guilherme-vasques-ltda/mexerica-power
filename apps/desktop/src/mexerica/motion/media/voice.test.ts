import assert from 'node:assert/strict'
import { test } from 'node:test'

import { mixAudio } from './mix.ts'

import type { SoundCue } from './mix.ts'

const hz = 48000
const cue: SoundCue = {
  id: 'line',
  ganho: 1,
  inicio: 0,
  corte: 0,
  duracao: 15,
  ataque: 0,
  cauda: 0,
}
const files = new Map([['line', new Blob(['line'])]])
const emptyLevels = new Set<string>()

function mockDecoded(samples: Float32Array) {
  class Offline {
    async decodeAudioData() {
      return { length: samples.length, numberOfChannels: 2, getChannelData: () => samples }
    }
  }
  Object.assign(globalThis, { OfflineAudioContext: Offline })
}

test('a nine second spoken line leaves a timed silence in a fifteen second cut', async (t) => {
  mockDecoded(new Float32Array(9 * hz).fill(0.4))
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'OfflineAudioContext')
  })
  const short = new Map<string, number>()
  const mix = await mixAudio(15, [cue], files, new Set(['line']), {
    onShortVoice: (id, end) => short.set(id, end),
  })
  const output = new DataView(await mix.arrayBuffer())

  assert.equal(short.get('line'), 9)
  assert.equal(output.byteLength, 44 + 15 * hz * 4)
  assert.ok(output.getInt16(44 + 8 * hz * 4, true) > 0)
  assert.equal(output.getInt16(44 + 9 * hz * 4, true), 0)
  await assert.rejects(mixAudio(15, [cue], files, emptyLevels), { asset: 'line', reason: 'short' })
})

test('the short voice notice uses timeline time and respects the source trim', async (t) => {
  mockDecoded(new Float32Array(2 * hz).fill(0.2))
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'OfflineAudioContext')
  })
  const notices: number[] = []
  const cut = { ...cue, corte: 0.5, inicio: 2, duracao: 3 }

  await mixAudio(5, [cut], files, new Set(['line']), {
    onShortVoice: (_, end) => notices.push(end),
  })
  assert.deepEqual(notices, [3.5])
})

test('peak protection on a later effect does not lower an earlier scene', async (t) => {
  mockDecoded(new Float32Array(hz).fill(0.5))
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'OfflineAudioContext')
  })
  const first = { ...cue, duracao: 0.25, ganho: 0.5 }
  const later = { ...first, inicio: 1, ganho: 3 }
  const before = await mixAudio(2, [first], files, emptyLevels)
  const after = await mixAudio(2, [first, later], files, emptyLevels)
  const a = new DataView(await after.arrayBuffer())

  assert.deepEqual(
    await before.slice(44, 44 + hz * 2).arrayBuffer(),
    await after.slice(44, 44 + hz * 2).arrayBuffer(),
  )
  assert.ok(Math.abs(a.getInt16(44 + hz * 4, true) / 32767 - 0.81) < 0.0001)
})
