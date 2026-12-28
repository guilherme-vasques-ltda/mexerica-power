import assert from 'node:assert/strict'
import test from 'node:test'

import { alignVoice } from './alignment.ts'
import { compactLaunch, launchDraft } from './launch.ts'
import { openProject, packProject } from './media/project.ts'
import { frameAt, phrases, reading, reveal, timingRange } from './phrasing.ts'
import { parseProduction, productionRequest } from './production.ts'
import { applyChanges, reviewChanges } from './revision.ts'
import { sambaPlan } from './samba.ts'

const original = sambaPlan()
const script = { estilo: 'samba', textos: { plano02: '300 | CAMISETAS | AINDA PRA HOJE?' } }
const times = [0, 0.6, 31 / 30, 31 / 30, 31 / 30]
const patch = { ...script, ritmos: { plano02: times }, pontes: { plano02: 'forma' } }
const plan = sambaPlan(patch)
const offer = (input: unknown) => ({
  id: 'proposal',
  block: '',
  input,
  plan: parseProduction(input),
})

test('a late phrase has 19 frames, not the entire SAMBA shot. Seven frames fix the longer copy', () => {
  const shot = (s: typeof plan) => reading(s.cenas[1], true)[2]

  assert.equal(shot(original).frames, 19)
  assert.equal(shot(original).warning !== undefined, false)
  assert.equal(shot(sambaPlan(script)).warning !== undefined, true)
  assert.equal(shot(plan).frames, 26)
  assert.equal(shot(plan).warning !== undefined, false)
  assert.equal(frameAt(plan.cenas[1].fim), 87)
  assert.equal(reveal(shot(plan), 1), '')
  assert.equal(reveal(shot(plan), 31 / 30), 'AINDA PRA HOJE?')
  assert.equal(reading(original.cenas[12], true)[0].frames, 15)
  assert.equal(reading(original.cenas[20], true)[0].frames, 20)
})

test('readability accounts for delayed words as well as full lines', () => {
  const shot = { ...original.cenas[0], texto: 'DÁ PRA FAZER', ritmo: [0, 0.2, 0.966] }

  const icon = { ...shot, texto: '👩🏽‍💻', ritmo: [0.9] }

  assert.equal(reading(icon, true)[0].warning, undefined)
  assert.deepEqual(reading(shot, true)[0].warning, { text: 'FAZER', frames: 1 })
  assert.equal(reveal(phrases(shot, true)[0], 0.19), 'DÁ')
  assert.equal(reveal(phrases(shot, true)[0], 0.2), 'DÁ PRA')
})

test('a phrase snaps as a unit, respecting adjacent words and fractional boundaries', () => {
  const shot = original.cenas[2]
  const range = timingRange(shot, [0.05, 0.1, 0.4, 0.8], 1, 2)
  const frames = (ns: number[]) => ns.map((t) => frameAt(shot.inicio + t))

  assert.deepEqual(frames(range.shift(0)), [88, 88, 97, 111])
  assert.deepEqual(frames(range.shift(200)), [88, 102, 111, 111])
  const line = timingRange(shot, [0.1, 0.4], 0, 2)

  assert.deepEqual(frames(line.shift(200)), [107, 116])
})

test('ElevenLabs character alignment and word JSON respect voice cuts and exact spoken order', () => {
  const shot = { ...original.cenas[0], inicio: 5, fim: 6 }
  const cue = { ...original.faixas[0], inicio: 5, corte: 0.5, duracao: 1 }
  const chars = Array.from('[a]Dá pra fazer!')
  const data = {
    characters: chars,
    character_start_times_seconds: chars.map((_, i) => 0.5 + i / 20),
    character_end_times_seconds: chars.map((_, i) => 0.5 + (i + 1) / 20),
  }
  const expected = [0.15, 0.3, 0.5]

  assert.deepEqual(alignVoice(data, shot, cue), expected)
  assert.deepEqual(alignVoice({ alignment: data }, shot, cue), expected)
  const words = ['Dá', 'pra', 'fazer!'].map((text, i) => ({
    text,
    start: expected[i] + 0.5,
    end: expected[i] + 0.6,
  }))

  assert.deepEqual(alignVoice({ words }, shot, cue), expected)
  assert.throws(() => alignVoice(words.slice(1), shot, cue))
  assert.throws(() => alignVoice(words, shot, { ...cue, reverso: true }))
  assert.throws(() => alignVoice(words, shot, { ...cue, duracao: 0.49 }))
  assert.throws(() => alignVoice({ ...data, characters: [] }, shot, cue))
})

test('one timing and bridge edit round trips through review, draft, request and local ZIP', async () => {
  const files = new Map([['voz', new Blob(['local'], { type: 'audio/flac' })]])
  const current = { plan: original, files }
  const changes = reviewChanges(current, offer(patch))

  assert.ok(changes)
  assert.deepEqual(
    changes.map((c) => c.id),
    ['scene:plano02'],
  )
  const revised = applyChanges(current, changes)

  assert.deepEqual(revised.plan, plan)
  assert.equal(revised.files.get('voz'), files.get('voz'))
  assert.deepEqual(original, sambaPlan())
  assert.deepEqual(launchDraft(productionRequest('editar', plan, 'plano02'))?.plan, plan)
  const unpacked = await openProject(new File([await packProject(revised)], 'cut.zip'))

  assert.deepEqual(unpacked.plan, plan)
  assert.equal(await unpacked.files.get('voz')?.text(), 'local')
  const next = offer({ estilo: 'samba', textos: { plano21: 'NOVO' } })
  const result = applyChanges(revised, reviewChanges(revised, next)!)

  assert.deepEqual(result.plan.cenas[1], plan.cenas[1])
  const shorter = offer({ estilo: 'samba', textos: { plano02: 'AGORA' } })
  const updated = applyChanges(revised, reviewChanges(revised, shorter)!)

  assert.equal(updated.plan.cenas[1].ritmo, undefined)
  assert.equal(updated.plan.cenas[1].ponte, 'forma')
  assert.deepEqual(compactLaunch(original).textos.plano02, original.cenas[1].texto)
})

test('timings and joins are validated on a general project and the template', () => {
  const general = {
    objetivo: 'Pedir',
    formato: '9:16',
    segundos: 2,
    ativos: [],
    cenas: [
      {
        id: 'a',
        inicio: 0,
        fim: 1,
        objetivo: 'Um',
        texto: 'Uma ideia',
        ativos: [],
        ritmo: [0.1, 0.6],
        ponte: 'palavra',
      },
      { id: 'b', inicio: 1, fim: 2, objetivo: 'Dois', texto: 'Ideia nova', ativos: [] },
    ],
  }
  const parsed = parseProduction(general)

  assert.equal(parsed.cenas[0].ponte, 'palavra')
  assert.equal(reveal(phrases(parsed.cenas[0], false)[0], 0.4), 'Uma')
  assert.deepEqual(parseProduction(JSON.parse(JSON.stringify(parsed))), parsed)
  for (const ritmo of [null, [], [0.1], [-0.1, 0.4], [1, 0], [0, 0.98], [NaN, 0.3], ['.2', 0.5]]) {
    assert.throws(() =>
      parseProduction({ ...general, cenas: [{ ...general.cenas[0], ritmo }, general.cenas[1]] }),
    )
  }
  for (const extra of [
    { ritmos: { plano02: [1] } },
    { ritmos: { plano22: [0] } },
    { pontes: { plano21: 'forma' } },
    { pontes: { plano01: 'external' } },
  ]) {
    assert.throws(() => sambaPlan({ estilo: 'samba', ...extra }))
  }
})
