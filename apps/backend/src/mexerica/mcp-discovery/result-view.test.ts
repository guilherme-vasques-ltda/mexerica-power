import { expect, test } from 'bun:test'

import { parseResultView, resultWindow } from './result-view'

test('views distinguish missing page metadata and an explicit last page', () => {
  const view = parseResultView({ path: ['orders'], limit: 1 })!

  expect(resultWindow({ orders: [1, 2] }, view)).toMatchObject({
    shown: 1,
    total: 2,
    nextOffset: 1,
    remotePage: { page: null, nextPage: 'unknown' },
  })
  expect(resultWindow({ orders: [1, 2], hasMore: false }, view)).toMatchObject({
    remotePage: { page: null, nextPage: 'none_reported' },
  })
})

test('windows cap content bytes and sum does not coerce numeric strings', () => {
  const data = { orders: [{ amount: 1 }, { amount: '2', note: 'é'.repeat(12_000) }] }
  const list = parseResultView({ path: ['orders'] })!
  const sum = parseResultView({ path: ['orders'], sum: 'amount', limit: 0 })!

  expect(resultWindow(data, list)).toMatchObject({ shown: 1, total: 2, nextOffset: 1 })
  expect(resultWindow(data, { ...list, offset: 1 })).toBeUndefined()
  expect(resultWindow(data, sum)).toBeUndefined()
  expect(
    parseResultView({ path: ['orders'], where: { field: 'amount', equals: {} } }),
  ).toBeUndefined()
})

test('sums numeric rows only within the safe magnitude at every step', () => {
  const view = parseResultView({ path: ['orders'], sum: 'amount', limit: 0 })!
  const sum = (...amounts: number[]) =>
    resultWindow({ orders: amounts.map((amount) => ({ amount })) }, view)
  const max = Number.MAX_SAFE_INTEGER

  expect(sum(max - 2, 2)).toMatchObject({ sum: max })
  expect(sum(1.25, -0.5)).toMatchObject({ sum: 0.75 })
  expect(sum(max, 2)).toBeUndefined()
  expect(sum(max, 0.25)).toBeUndefined()
  expect(sum(0.25, max)).toBeUndefined()
  expect(sum(max, 2, -2)).toBeUndefined()
  expect(sum(-max, -2, 2)).toBeUndefined()
})
