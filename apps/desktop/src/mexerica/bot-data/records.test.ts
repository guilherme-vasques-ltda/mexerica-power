import assert from 'node:assert/strict'
import test from 'node:test'

import { filterRecords, summarize } from './records.ts'

test('combines source, record, bot and dataset filters without changing the snapshot', () => {
  const row = {
    id: 'r',
    bot: 'Lima',
    dataset: 'Leituras',
    label: 'Ficção',
    source: 'Caderno',
    purpose: 'Hábito',
    date: '2026-12-15',
    updated: 1,
    value: 12,
    unit: 'páginas',
  }

  assert.deepEqual(filterRecords([row], 'ficção', 'Lima', 'Leituras'), [row])
  assert.deepEqual(filterRecords([row], 'caderno', '', ''), [row])
  assert.deepEqual(filterRecords([row], '', 'Outro', ''), [])
  assert.deepEqual(filterRecords([row], '', '', 'Outro'), [])
})

test('counts a shared physical file once, includes sidecars but never adds reusable pages', () => {
  const item = {
    id: 'a',
    bot: 'Lima',
    dataset: 'p',
    name: 'Projects',
    main: 900,
    auxiliary: 100,
    reusable: 400,
    updated: 1,
    measured: 2,
  }

  assert.equal(summarize([item, { ...item, bot: 'Other' }]).total, 1000)
  assert.equal(summarize([{ ...item, main: null }]).total, null)
  assert.equal(summarize([]).total, 0)
})
