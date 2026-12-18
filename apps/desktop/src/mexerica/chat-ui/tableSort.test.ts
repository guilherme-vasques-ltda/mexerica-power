import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  compareTableValues,
  nextSortState,
  parseSortableIsoDate,
  parseSortableNumber,
  safeTableDataToCsv,
  sanitizeCsvCell,
  sortedRowIndices,
} from './tableSort.ts'

test('nextSortState cycles none → asc → desc → none and resets on column change', () => {
  assert.deepEqual(nextSortState(null, 1), { column: 1, direction: 'asc' })
  assert.deepEqual(nextSortState({ column: 1, direction: 'asc' }, 1), {
    column: 1,
    direction: 'desc',
  })
  assert.equal(nextSortState({ column: 1, direction: 'desc' }, 1), null)
  assert.deepEqual(nextSortState({ column: 1, direction: 'desc' }, 2), {
    column: 2,
    direction: 'asc',
  })
})

test('parseSortableNumber handles dot/comma decimals, thousands, currency and percent', () => {
  assert.equal(parseSortableNumber('42'), 42)
  assert.equal(parseSortableNumber('-12.5'), -12.5)
  assert.equal(parseSortableNumber('42,5'), 42.5)
  assert.equal(parseSortableNumber('1,234.56'), 1234.56)
  assert.equal(parseSortableNumber('1.234,56'), 1234.56)
  assert.equal(parseSortableNumber('R$ 2.500,00'), 2500)
  assert.equal(parseSortableNumber('$19.90'), 19.9)
  assert.equal(parseSortableNumber('85,4%'), 85.4)
  assert.equal(parseSortableNumber('2026-12-18'), null)
  assert.equal(parseSortableNumber('abc'), null)
  assert.equal(parseSortableNumber(''), null)
})

test('parseSortableIsoDate parses ISO dates and rejects invalid calendar dates', () => {
  const d1 = parseSortableIsoDate('2026-01-05')
  const d2 = parseSortableIsoDate('2026-12-18')
  const d3 = parseSortableIsoDate('2026-12-18T14:30:00Z')

  assert.ok(d1 !== null && d2 !== null && d3 !== null)
  assert.ok(d1 < d2 && d2 < d3)
  assert.equal(parseSortableIsoDate('2026-02-31'), null)
  assert.equal(parseSortableIsoDate('not-a-date'), null)
})

test('compareTableValues compares numbers numerically, dates chronologically, and text by locale', () => {
  assert.ok(compareTableValues('2', '10') < 0)
  assert.ok(compareTableValues('9,5', '10,2') < 0)
  assert.ok(compareTableValues('2026-01-02', '2026-01-10') < 0)
  assert.ok(compareTableValues('alpha', 'Beta') < 0)
})

test('sortedRowIndices sorts asc/desc and keeps empty values at the bottom', () => {
  const values = ['100', '', '2', '10', '  ']

  assert.deepEqual(sortedRowIndices(values, 'asc'), [2, 3, 0, 1, 4])
  assert.deepEqual(sortedRowIndices(values, 'desc'), [0, 3, 2, 1, 4])
})

test('sortedRowIndices preserves original order on ties', () => {
  assert.deepEqual(sortedRowIndices(['10', '10', '5'], 'asc'), [2, 0, 1])
  assert.deepEqual(sortedRowIndices(['10', '10', '5'], 'desc'), [0, 1, 2])
})

test('sanitizeCsvCell neutralizes formula prefixes', () => {
  assert.equal(sanitizeCsvCell('=1+1'), "'=1+1")
  assert.equal(sanitizeCsvCell('+cmd'), "'+cmd")
  assert.equal(sanitizeCsvCell('-1+1'), "'-1+1")
  assert.equal(sanitizeCsvCell('@SUM(A1)'), "'@SUM(A1)")
  assert.equal(sanitizeCsvCell('\tfoo'), "'\tfoo")
  assert.equal(sanitizeCsvCell('\rbar'), "'\rbar")
  assert.equal(sanitizeCsvCell('normal text'), 'normal text')
  assert.equal(sanitizeCsvCell('123'), '123')
})

test('safeTableDataToCsv protects both headers and body cells against CSV formula injection', () => {
  const csv = safeTableDataToCsv({
    headers: ['Item', '=Header'],
    rows: [
      ['Widget', '=1+1'],
      ['Total', '=SUM(A1,B1)'],
      ['Note', 'plain'],
    ],
  })

  assert.equal(
    csv,
    ["Item,'=Header", "Widget,'=1+1", 'Total,"\'=SUM(A1,B1)"', 'Note,plain'].join('\n'),
  )
})
