import assert from 'node:assert/strict'
import { test } from 'node:test'

import { sambaPlan } from '../samba.ts'

import { currentJoin, paintContinuity, sharedWord } from './continuity.ts'
import { paintShot } from './production.ts'

import type { Production } from '../productionTypes.ts'

test('keeps original spelling, ignores punctuation and matches only whole words or numbers', () => {
  assert.equal(sharedWord('DÁ PRA FAZER', '300 | CAMISETAS | PRA HOJE?'), '')
  assert.equal(sharedWord('1 | 10 | 100', '300 | CAMISETAS'), '')
  assert.equal(sharedWord('100 | CAMISETAS', 'As 100 camisetas'), '100')
  assert.equal(sharedWord('A | AÇÃO!', 'A ação no palco'), 'AÇÃO')
  assert.equal(sharedWord('پورا دن', 'آج کا دن'), 'دن')
  assert.equal(sharedWord('... | ?!', '?!'), '')
})

function paint(plan: Production, time: number) {
  const calls: unknown[][] = []
  const ctx = new Proxy(
    {},
    {
      get:
        (_, key) =>
        (...args: unknown[]) => {
          calls.push([key, ...args])
          if (key === 'measureText')
            return {
              actualBoundingBoxAscent: 65,
              actualBoundingBoxDescent: 2,
              actualBoundingBoxLeft: 0,
              actualBoundingBoxRight: 115,
            }
        },
      set: (_, key, value) => {
        calls.push([key, value])

        return true
      },
    },
  )
  const canvas = { width: 540, height: 960, getContext: () => ctx } as HTMLCanvasElement
  const index = plan.cenas.findIndex((shot) => time < shot.fim)

  paintContinuity(canvas, plan, currentJoin(plan, index, time))

  return calls
}

test('an unmarked cut and the end of the film keep the base art untouched', () => {
  const plan = sambaPlan()

  assert.deepEqual(paint(plan, 17.375), [])
  plan.cenas[20].ponte = 'forma'
  assert.deepEqual(paint(plan, 29.98), [])
})

const radius = (calls: unknown[][]) => Number(calls.find(([k]) => k === 'arc')?.[3])

test('the aperture grows on one side and closes on the other, with the same result on seek', () => {
  const plan = sambaPlan()
  const cut = plan.cenas[12].fim

  plan.cenas[12].ponte = 'forma'
  const before = paint(plan, cut - 0.1)
  const center = paint(plan, cut)
  const after = paint(plan, cut + 0.1)

  assert.ok(radius(before) < radius(center))
  assert.equal(radius(before), radius(after))
  assert.ok(center.some(([k, v]) => k === 'fillStyle' && v === '#ffcb09'))
  assert.deepEqual(paint(plan, cut - 0.1), before)
  assert.deepEqual(paint(plan, cut - 0.3), [])
  assert.deepEqual(paint(plan, cut + 0.3), [])
  plan.cenas[12].ponte = 'palavra'
  assert.deepEqual(paint(plan, cut), center)
})

test('the word mask respects the outgoing onset, spans the join and never leaks into the next one', () => {
  const plan = sambaPlan()
  const source = plan.cenas[12]
  const cut = source.fim

  source.ponte = 'palavra'
  source.ritmo = [0, 0.5, 1.8]
  plan.cenas[13].texto = '100 | CAMISETAS'
  assert.deepEqual(paint(plan, cut - 0.22), [])
  for (const at of [cut - 0.12, cut, cut + 0.12]) {
    const calls = paint(plan, at)

    assert.deepEqual(
      calls.filter(([k]) => k === 'fillText').map(([, word]) => word),
      ['100'],
    )
    assert.ok(calls.some(([k, v]) => k === 'globalCompositeOperation' && v === 'destination-in'))
    assert.equal(calls.at(-1)?.[0], 'restore')
  }
  assert.deepEqual(paint(plan, cut + 0.22), [])
})

test('short consecutive scenes keep one handoff at a time and honor the local accent', () => {
  const plan = sambaPlan()
  const shots = plan.cenas.slice(0, 3)

  delete plan.estilo
  plan.marca = {
    nome: 'Teste',
    papel: '#ffffff',
    tinta: '#222222',
    destaque: '#dd2619',
    fonte: 'serifa',
  }
  shots[0].ponte = 'forma'
  shots[1].ponte = 'forma'
  shots[1].fim = 1.1
  shots[2].inicio = 1.1
  assert.deepEqual(paint(plan, 1.05), [])
  for (const at of [1, 1.1]) {
    const calls = paint(plan, at)

    assert.equal(calls.filter(([k]) => k === 'fill').length, 1)
    assert.ok(calls.some(([k, v]) => k === 'fillStyle' && v === '#dd2619'))
  }
})

test('a number moves out of the general title and returns to its own space without a duplicate', () => {
  const plan = sambaPlan()

  delete plan.estilo
  const a = plan.cenas[0]
  const b = plan.cenas[1]

  a.texto = '300'
  a.ponte = 'palavra'
  b.texto = 'AGORA 300 PEÇAS'
  const text: string[] = []
  const ctx = new Proxy(
    {},
    {
      get: (_, key) => (word: string) => {
        if (key === 'fillText') text.push(word)
        if (key === 'measureText')
          return {
            width: word.length * 15,
            actualBoundingBoxLeft: 0,
            actualBoundingBoxRight: word.length * 15,
            actualBoundingBoxAscent: 40,
            actualBoundingBoxDescent: 0,
          }
      },
    },
  )
  const canvas = { width: 540, height: 960, getContext: () => ctx } as HTMLCanvasElement

  for (const at of [0.9, 1, 1.1, 1.8]) {
    const index = at < 1 ? 0 : 1
    const link = currentJoin(plan, index, at)
    const anchor = paintShot(canvas, at, plan.cenas[index], undefined, undefined, link?.index)

    paintContinuity(canvas, plan, link, anchor)
    assert.equal(text.join(' ').match(/300/gu)?.length, 1)
    if (index) assert.ok(text.join(' ').includes('PEÇAS'))
    assert.equal(Boolean(anchor), at < 1.8)
    text.length = 0
  }
})

test('the shot focus positions the aperture at the cut and an incoming wipe keeps its word hidden', () => {
  const plan = sambaPlan()

  delete plan.estilo
  const from = plan.cenas[0]

  from.ficha = { foco: [0.25, 0.75, 0.2] }
  from.ponte = 'forma'
  const arc = paint(plan, from.fim).find(([k]) => k === 'arc')

  assert.deepEqual(arc?.slice(1, 4), [135, 720, 54])
  from.ponte = 'palavra'
  from.texto = '300'
  plan.cenas[1].texto = '300'
  plan.cenas[1].ficha = { mascara: { inicio: 0, fim: 9, lado: 'direita' } }
  assert.ok(!currentJoin(plan, 1, from.fim)?.word)
})
