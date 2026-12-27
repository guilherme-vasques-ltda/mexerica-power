import assert from 'node:assert/strict'
import test from 'node:test'

import { compareRange, comparisonScenes } from './comparison.ts'
import { launchPlan } from './launch.ts'
import { sambaPlan } from './samba.ts'

test('scoped A/B finds only visible changes, including direction without new copy', () => {
  const before = sambaPlan()
  const after = sambaPlan({
    estilo: 'samba',
    ritmos: { plano02: [0, 0.6, 1.03, 1.31] },
    pontes: { plano05: 'forma' },
    textos: { plano21: 'AGORA | SEU NEGÓCIO. | SEU RITMO.' },
  })

  assert.deepEqual(comparisonScenes(before, structuredClone(before)), [])
  assert.deepEqual(comparisonScenes(before, after), [1, 4, 20])
  assert.equal(before.cenas[1].ritmo, undefined)
  assert.equal(before.cenas[4].ponte, undefined)
  const notes = structuredClone(before)

  notes.cenas[2].fala = 'Regravar a voz'
  assert.deepEqual(comparisonScenes(before, notes), [])
})

test('a single media player cannot compare incompatible footage, shot order or timing', () => {
  const a = sambaPlan()
  const b = sambaPlan({ estilo: 'samba', textos: { plano03: 'QUAL HORÁRIO?' } })

  for (const changed of [
    { midia: 'video04' },
    { corte: 1.5 },
    { id: 'outra-cena' },
    { inicio: 0.1 },
    { fim: 1.5 },
  ]) {
    const copy = structuredClone(b)

    Object.assign(copy.cenas[0], changed)
    assert.deepEqual(comparisonScenes(a, copy), [])
  }
  assert.deepEqual(comparisonScenes(a, launchPlan()), [])
  assert.deepEqual(comparisonScenes(a, { ...b, cenas: b.cenas.slice(1) }), [])
  assert.deepEqual(comparisonScenes(a, { ...b, segundos: 29 }), [])
})

test('preview covers both sides of transitions without seeking past the film', () => {
  const plan = sambaPlan()
  const shot = plan.cenas[1]
  const range = compareRange(shot, plan.segundos)

  assert.equal(range.start, 0.6)
  assert.equal(range.end, 3.275)
  assert.ok(range.at >= shot.inicio && range.at < shot.fim)
  assert.equal(compareRange(plan.cenas[0], 30).start, 0)
  assert.equal(compareRange(plan.cenas[20], 30).end, 30)
})

test('format and event changes can be compared throughout a launch', () => {
  const a = launchPlan()
  const b = launchPlan({ estilo: 'lancamento', evento: { nome: 'Outra feira' } })
  const every = a.cenas.map((_, i) => i)

  assert.deepEqual(comparisonScenes(a, b), every)
  assert.deepEqual(comparisonScenes(a, { ...a, formato: '16:9' }), every)
})
