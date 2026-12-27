import assert from 'node:assert/strict'
import { test } from 'node:test'

import { sambaPlan } from '../samba.ts'

import { collectAccents, findAccents } from './accents.ts'

import type { Accent } from './accents.ts'
import type { SoundCue } from './mix.ts'

const cue: SoundCue = { id: 'a', inicio: 0, duracao: 1, corte: 0, ganho: 1, ataque: 0, cauda: 0 }
const rate = 48_000

test('the mixer offers music and effect markers only in SAMBA and general projects', () => {
  const plan = sambaPlan()
  const pcm = new Float32Array(rate)
  const source = { sampleRate: rate, numberOfChannels: 1, getChannelData: () => pcm }

  pcm[rate / 2] = 1
  for (const estilo of ['samba', undefined] as const) {
    const hits: Accent[] = []
    const collect = collectAccents({ ...plan, estilo }, hits)

    assert.ok(collect)
    for (const id of ['voz', 'musica', 'efeito']) collect(id, source, [{ ...cue, id }])
    assert.deepEqual(
      hits.map((hit) => [hit.kind, hit.at]),
      [
        ['musica', 0.5],
        ['efeito', 0.5],
      ],
    )
  }
  assert.equal(collectAccents({ ...plan, estilo: 'pulso' }, []), undefined)
})

test('irregular musical hits survive opposite stereo polarity and a sustained bed', () => {
  const pcm = Float32Array.from(
    { length: rate },
    (_, i) => 0.07 * Math.sin((2 * Math.PI * 200 * i) / rate),
  )
  const marks = [0.127, 0.524, 0.83]

  for (const at of marks) {
    const start = Math.round(at * rate)

    for (let j = 0; j < 400; j++) pcm[start + j] += 0.1 * Math.sin(0.6 * j)
  }
  const copy = pcm.slice()
  const hits = findAccents([pcm, pcm.map((v) => -v)], rate, 'musica', [cue])

  assert.deepEqual(pcm, copy)
  assert.equal(hits.length, marks.length)
  for (const [i, hit] of hits.entries()) {
    assert.equal(hit.kind, 'musica')
    assert.ok(Math.abs(hit.at - marks[i]) < 0.011)
    assert.ok(hit.strength > 0 && hit.strength <= 1)
  }
})

test('trims and repeated reverse cues are timed from the audible side of the clip', () => {
  const hz = 44_100
  const pcm = new Float32Array(hz)

  pcm.fill(0.32, hz * 0.3, hz * 0.34)
  pcm[hz * 0.05] = 0.85
  pcm[hz * 0.88] = 0.91
  const cuts = [
    { ...cue, corte: 0.5, inicio: 2, duracao: 0.35, reverso: true },
    { ...cue, corte: 0.2, inicio: 0.25, duracao: 0.25 },
    { ...cue, inicio: 1, ganho: 0 },
    { ...cue, inicio: 3, corte: 1.1 },
  ]
  const hits = findAccents([pcm], hz, 'efeito', cuts)

  assert.equal(hits.length, 2)
  assert.ok(Math.abs(hits[0].at - 0.35) < 0.011)
  assert.ok(Math.abs(hits[1].at - 2.16) < 0.011)
})

test('quiet clicks remain candidates, but mutes, pan and fades remove inaudible clicks', () => {
  const pcm = new Float32Array(rate)

  pcm[0] = 1
  pcm[rate / 2] = 0.05
  pcm[rate - 1] = 1
  const fade = { ...cue, ataque: 0.02, cauda: 0.03 }
  const channels = [pcm, new Float32Array(rate)]
  const hits = findAccents(channels, rate, 'efeito', [fade])

  assert.equal(hits.length, 1)
  assert.equal(hits[0].at, 0.5)
  assert.deepEqual(findAccents(channels, rate, 'efeito', [{ ...fade, pan: 1 }]), [])
  assert.deepEqual(findAccents(channels, rate, 'efeito', [{ ...fade, ganho: 0 }]), [])
  const louder = findAccents(channels, rate, 'efeito', [{ ...fade, ganho: 2 }])

  assert.ok(louder[0].strength > hits[0].strength)
})

test('stationary signals and noise do not generate an artificial beat grid', () => {
  let seed = 13
  const noise = Float32Array.from({ length: rate }, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0

    return seed / 4294967296 - 0.5
  })
  const signal = Float32Array.from(
    { length: rate },
    (_, i) => 0.2 * Math.sin((2 * Math.PI * 440 * i) / rate),
  )

  for (const pcm of [noise, signal, new Float32Array(rate), new Float32Array(rate).fill(0.1)]) {
    assert.deepEqual(findAccents([pcm], rate, 'musica', [cue]), [])
  }
})

test('only the strongest nearby attack survives, even across copies of a cue', () => {
  const pcm = new Float32Array(rate)

  pcm[rate * 0.2] = 0.1
  pcm[rate * 0.24] = 0.9
  pcm[rate * 0.35] = 0.5
  const sfx = findAccents([pcm], rate, 'efeito', [cue, cue])
  const music = findAccents([pcm], rate, 'musica', [cue, cue])

  assert.deepEqual(
    sfx.map((h) => h.at),
    [0.24, 0.35],
  )
  assert.deepEqual(
    music.map((h) => h.at),
    [0.24],
  )
})

test('a dense track has a bounded, ordered shortlist regardless of cue count', () => {
  const hz = 8_000
  const pcm = new Float32Array(30 * hz)

  for (let i = 0; i < pcm.length; i += hz / 8) pcm[i] = 0.25
  const hits = findAccents([pcm], hz, 'efeito', [{ ...cue, duracao: 30 }])

  assert.equal(hits.length, 128)
  assert.ok(hits.every((hit, i) => !i || hit.at > hits[i - 1].at))
})
