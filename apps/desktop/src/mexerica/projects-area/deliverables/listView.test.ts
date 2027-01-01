import assert from 'node:assert/strict'
import { test } from 'node:test'

import { byLastChange, byTitle, searchDeliverables } from './listView.ts'

import type { DeliverableSummary } from './contract.ts'

const item = (id: string, title: string, folder: string, updatedAt: string) =>
  ({ id, title, folder, updatedAt }) as DeliverableSummary
const frete = item('b', 'Tabela de frete', 'Preços/Região Sul', '2026-12-10T10:00:00.000Z')
const outra = item('a', 'Tabela de frete', 'Agência', '2026-12-10T10:00:00.000Z')
const plano = item('c', 'Plano de lançamento', '', '2026-12-30T10:00:00.000Z')
const all = [frete, outra, plano]
const ids = (items: DeliverableSummary[]) => items.map((entry) => entry.id)

test('finds a title or a whole folder name in any case or accent', () => {
  assert.deepEqual(ids(searchDeliverables(all, 'TABELA')), ['b', 'a'])
  assert.deepEqual(ids(searchDeliverables(all, 'lancamento')), ['c'])
  assert.deepEqual(ids(searchDeliverables(all, 'precos/regiao sul')), ['b'])
  assert.deepEqual(ids(searchDeliverables(all, 'frete agencia')), ['a'])
  assert.deepEqual(searchDeliverables(all, 'frete zebra'), [])
})

test('an empty or blank search keeps the whole list', () => {
  assert.deepEqual(searchDeliverables(all, ''), all)
  assert.deepEqual(searchDeliverables(all, '   '), all)
})

test('the same title falls back to the id, in both orders and from any start', () => {
  for (const start of [all, all.toReversed()]) {
    assert.deepEqual(ids(start.toSorted(byLastChange)), ['c', 'a', 'b'])
    assert.deepEqual(ids(start.toSorted(byTitle)), ['c', 'a', 'b'])
  }
})

test('a date that cannot be read goes last', () => {
  const broken = item('0', 'Sem data', '', 'ontem')

  assert.deepEqual(ids([broken, frete].toSorted(byLastChange)), ['b', '0'])
})
