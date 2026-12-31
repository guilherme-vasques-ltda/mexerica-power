// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Every check of the Skyberga requests, proved against what a run could leave behind.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { cases, empty } from './skyberga-requests/cases.mjs'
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

for (const one of cases)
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
