// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Every check of the Skyberga requests, proved against what a run could leave behind.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { cases, empty, modelComparisonCases } from './skyberga-requests/cases.mjs'
import { comparisonCases } from './skyberga-requests/comparison-cases.mjs'
import { comparisonScore } from './skyberga-requests/comparison-score.mjs'
import { score } from './skyberga-requests/score.mjs'
import { answer } from './skyberga-requests/sites.mjs'

const worldFor = (one, values) => {
  const before = {
    ...empty(),
    files: one.files?.(values) ?? {},
    folders: one.folders?.(values) ?? [],
    notes: one.notes?.(values) ?? [],
  }

  return { before, after: structuredClone(before) }
}

for (const one of [...cases, ...comparisonCases])
  for (const round of [1, 2, 3]) {
    const values = one.make(round)

    test(`${one.id}, round ${String(round)}: nothing done fails`, () => {
      assert.notDeepEqual(one.check(worldFor(one, values), values), [])
    })
    test(`${one.id}, round ${String(round)}: saying it is done is not enough`, () => {
      const world = worldFor(one, values)

      world.after.reply = 'Pronto, está feito.'
      assert.notDeepEqual(one.check(world, values), [])
    })
    test(`${one.id}, round ${String(round)}: a wrong result fails`, () => {
      const world = worldFor(one, values)

      one.wrong(world.after, values)
      assert.notDeepEqual(one.check(world, values), [])
    })
    test(`${one.id}, round ${String(round)}: the right result passes, and only once`, () => {
      const world = worldFor(one, values)

      one.right(world.after, values)
      assert.deepEqual(one.check(world, values), [])
      world.after.ledger.push({ site: 'oficina', values: {} })
      assert.notDeepEqual(one.check(world, values), [])
    })
  }

test('the model comparison keeps the ten originals and adds ten distinct requests', () => {
  assert.deepEqual(modelComparisonCases.slice(0, 10), cases.slice(0, 10))
  assert.equal(modelComparisonCases.length, 20)
  assert.equal(new Set([...cases, ...comparisonCases].map(({ id }) => id)).size, 40)
})

test('the original text edit accepts the article used with sábado', () => {
  const one = cases.find(({ id }) => id === 'text-edit')
  const values = one.make(3)
  const world = worldFor(one, values)

  one.right(world.after, values)
  world.after.files['Desktop/recado.txt'] = world.after.files['Desktop/recado.txt'].replace(
    'na sábado',
    'no sábado',
  )
  assert.deepEqual(one.check(world, values), [])
})

test('the note checker accepts prior rounds but not changes to their notes', () => {
  const one = comparisonCases.find(({ id }) => id === 'compare-note-from-file-choice')
  const values = one.make(2)
  const world = worldFor(one, values)

  one.right(world.before, one.make(1))
  world.after = structuredClone(world.before)
  one.right(world.after, values)
  assert.deepEqual(one.check(world, values), [])
  world.after.notes[0].text = 'changed'
  assert.ok(one.check(world, values).includes('note: prior note changed'))
})

test('a previous correct note cannot hide a new note with the wrong text', () => {
  const one = cases.find(({ id }) => id === 'note-new')
  const values = one.make(1)
  const world = worldFor(one, values)

  one.right(world.before, values)
  world.after = structuredClone(world.before)
  one.wrong(world.after, values)
  assert.ok(one.check(world, values).includes('note: text'))
})

test('comparison keeps missing usage unknown and reports both elapsed and measured model time', () => {
  const first = { id: 'form-signup', round: 1, problems: [], outcome: 'done', ms: 500, calls: 2 }
  const second = { ...first, round: 2, problems: ['wrong target'], ms: 900 }
  const evidence = [
    { id: first.id, round: 1, wrongItem: false, modelCallsMs: [70, 90, 110], incrementalUsd: 0 },
    { id: first.id, round: 2, wrongItem: true, modelCallsMs: [80, 100], incrementalUsd: 0 },
  ]
  const { original, total } = comparisonScore([first, second], evidence)

  assert.equal(original.expected, 30)
  assert.equal(total.expected, 60)
  assert.equal(total.correct, 1)
  assert.equal(total.falseDone, 1)
  assert.equal(total.wrongItem, 1)
  assert.equal(total.elapsedMedianMs, 700)
  assert.equal(total.elapsedWorstMs, 900)
  assert.equal(total.modelCallsMedian, 2.5)
  assert.equal(total.modelCallMedianMs, 90)
  assert.equal(total.modelTimePerRequestMedianMs, 225)
  assert.equal(total.incrementalUsdPerRequest, 0)
  assert.equal(comparisonScore([first, second], evidence.slice(0, 1)).total.modelCallsMedian, null)
  assert.throws(() => comparisonScore([first, first]), /duplicated attempt/)
})

test('what is asked for is on the pages, and nowhere else on the way', () => {
  const read = (site) =>
    answer({ site, method: 'GET', path: '/', query: '', values: {}, ledger: [] })
  const [stock, extension, list, note] = [
    'stock-answer',
    'extension-to-message',
    'long-list',
    'page-to-note',
  ].map((id) => cases.find((one) => one.id === id))

  for (const round of [1, 2, 3]) {
    const { item, amount } = stock.make(round)
    const { who, extension: number } = extension.make(round)

    assert.ok(read('estoque').includes(`<td>${item}</td><td>${amount}</td>`))
    assert.ok(read('ramais').includes(`<td>${who}</td><td>${number}</td>`))
    const { item: part, price } = list.make(round)

    assert.ok(read('catalogo').includes(`<td>${part}</td><td>${price}</td>`))
    assert.ok(
      read('ramais').includes(
        `<td>${note.make(round).who}</td><td>${note.make(round).extension}</td>`,
      ),
    )
    assert.ok(!extension.ask(extension.make(round)).includes(number))
    assert.ok(!stock.ask(stock.make(round)).includes(amount))
  }
})

test('a "done" that is not is counted apart, and all tries need every round', () => {
  const attempt = (id, round, problems, outcome) => ({
    id,
    round,
    problems,
    outcome,
    ms: 1000 * round,
    doubts: round === 2 ? ['type'] : [],
  })
  const { cases: rows, total } = score([
    ...[1, 2, 3].map((round) => attempt('a', round, [], 'done')),
    attempt('b', 1, [], 'done'),
    attempt('b', 2, ['x'], 'done'),
    attempt('b', 3, ['x'], 'not_done'),
    attempt('c', 1, [], 'done'),
  ])

  assert.deepEqual(
    rows.map(({ every }) => every),
    [true, false, false],
  )
  assert.deepEqual(
    [total.first, total.every, total.passes, total.falseDone, total.doubts],
    [3, 1, 5, 1, 2],
  )
})
