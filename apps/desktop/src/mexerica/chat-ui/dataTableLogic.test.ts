import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { test } from 'node:test'

import { parseBlock } from '@mexerica/chat-ui'

import {
  columnAlignment,
  DATA_TABLE_PAGE_SIZE,
  exportDataTable,
  filterDataTableRows,
  formatCellDisplay,
  paginateDataTableRows,
  sortDataTableRows,
} from './dataTableLogic.ts'

import type { DataTableColumn, DataTableRow } from '@mexerica/chat-ui'

const COLUMNS: DataTableColumn[] = [
  { key: 'name', label: 'Cliente', type: 'text' },
  { key: 'orders', label: 'Pedidos', type: 'number' },
  { key: 'revenue', label: 'Receita', type: 'currency' },
  { key: 'margin', label: 'Margem', type: 'percent' },
  { key: 'updated', label: 'Atualizado', type: 'date' },
  { key: 'doc', label: 'Link', type: 'link' },
]

const ROWS: DataTableRow[] = [
  {
    name: 'Beta Ltda',
    orders: 25,
    revenue: 1250.5,
    margin: 18.5,
    updated: '2026-03-15',
    doc: { label: 'Contrato B', url: 'https://docs.example.com/b' },
  },
  {
    name: '=SUM(A1:A2)',
    orders: 100,
    revenue: 9800.75,
    margin: 24.2,
    updated: '2026-01-10',
    doc: 'https://docs.example.com/a',
  },
  {
    name: 'Alfa Comércio',
    orders: null,
    revenue: 420.0,
    margin: 9.0,
    updated: '2026-05-01',
    doc: null,
  },
]

test('numeric columns default to right alignment and format values by type and locale', () => {
  assert.equal(columnAlignment(COLUMNS[0]!), 'left')
  assert.equal(columnAlignment(COLUMNS[1]!), 'right')
  assert.equal(columnAlignment(COLUMNS[2]!), 'right')
  assert.equal(columnAlignment(COLUMNS[3]!), 'right')

  const num = formatCellDisplay(1250.5, COLUMNS[1]!, 'BRL', 'pt-BR')

  assert.equal(num.kind, 'text')
  assert.equal(num.text, '1.250,5')

  const cur = formatCellDisplay(1250.5, COLUMNS[2]!, 'BRL', 'pt-BR')

  assert.equal(cur.kind, 'text')
  assert.match(cur.text, /1\.250,50/)

  const pct = formatCellDisplay(18.5, COLUMNS[3]!, 'BRL', 'pt-BR')

  assert.equal(pct.kind, 'text')
  assert.equal(pct.text, '18,5%')

  const link = formatCellDisplay(ROWS[0]!.doc, COLUMNS[5]!, 'BRL', 'pt-BR')

  assert.deepEqual(link, {
    kind: 'link',
    label: 'Contrato B',
    url: 'https://docs.example.com/b',
  })

  const unsafeScheme = ['java', 'script:'].join('')
  const unsafe = formatCellDisplay(
    { label: 'Bad', url: `${unsafeScheme}alert(1)` },
    COLUMNS[5]!,
    'BRL',
    'pt-BR',
  )

  assert.deepEqual(unsafe, { kind: 'text', text: 'Bad' })
})

test('catalog rejects javascript: URLs in data-table link columns', () => {
  const unsafeScheme = ['java', 'script:'].join('')
  const parsed = parseBlock({
    v: 1,
    type: 'data-table',
    props: {
      columns: [{ key: 'doc', label: 'Link', type: 'link' }],
      rows: [{ doc: `${unsafeScheme}alert(1)` }],
    },
  })

  assert.equal(parsed.ok, false)
})

test('sorts by number, date, and text while keeping null/empty cells at the bottom', () => {
  const byOrdersAsc = sortDataTableRows(ROWS, COLUMNS, { column: 1, direction: 'asc' }, 'pt-BR')

  assert.deepEqual(
    byOrdersAsc.map((r) => r.orders),
    [25, 100, null],
  )

  const byOrdersDesc = sortDataTableRows(ROWS, COLUMNS, { column: 1, direction: 'desc' }, 'pt-BR')

  assert.deepEqual(
    byOrdersDesc.map((r) => r.orders),
    [100, 25, null],
  )

  const byDateAsc = sortDataTableRows(ROWS, COLUMNS, { column: 4, direction: 'asc' }, 'pt-BR')

  assert.deepEqual(
    byDateAsc.map((r) => r.updated),
    ['2026-01-10', '2026-03-15', '2026-05-01'],
  )
})

test('filters rows case-insensitively and paginates in chunks of 50', () => {
  const matched = filterDataTableRows(ROWS, COLUMNS, 'alfa', 'BRL', 'pt-BR')

  assert.equal(matched.length, 1)
  assert.equal(matched[0]!.name, 'Alfa Comércio')

  const big = Array.from({ length: 125 }, (_, i) => ({ name: `Item ${String(i + 1)}` }))
  const page1 = paginateDataTableRows(big, 1)

  assert.equal(page1.items.length, DATA_TABLE_PAGE_SIZE)
  assert.equal(page1.pageCount, 3)
  assert.equal(page1.start, 1)
  assert.equal(page1.end, 50)

  const page3 = paginateDataTableRows(big, 3)

  assert.equal(page3.items.length, 25)
  assert.equal(page3.start, 101)
  assert.equal(page3.end, 125)
})

test('finds accented names and links with plain or pasted text and preserves original cells', () => {
  const rows = [
    {
      ...ROWS[0]!,
      name: 'São Paulo',
      doc: { label: 'Condição de entrega', url: 'https://docs.example.com/ship' },
    },
    { ...ROWS[1]!, name: 'Sa\u0303o Bento' },
    ROWS[2]!,
  ]
  const filter = (query: string) => filterDataTableRows(rows, COLUMNS, query, 'BRL', 'pt-BR')

  for (const query of [
    ' SAO PAULO ',
    'Sa\u0303o Paulo',
    'condicao',
    '/ship',
    '1.250,50',
    '1250.5',
  ]) {
    assert.deepEqual(filter(query), [rows[0]])
  }
  assert.deepEqual(filter('São Bento'), [rows[1]])
  assert.deepEqual(filter('  '), rows)

  const csv = exportDataTable(COLUMNS, filter('sao'), 'csv', 'BRL', 'pt-BR')

  assert.match(csv, /São Paulo/)
  assert.match(csv, /Sa\u0303o Bento/)
})

test('CSV export neutralizes formula prefixes and keeps raw unformatted numbers', () => {
  const csv = exportDataTable(COLUMNS, ROWS, 'csv', 'BRL', 'pt-BR')

  assert.ok(csv.includes("'=SUM(A1:A2)"), 'formula cell must be prefixed with single quote')
  assert.ok(csv.includes('1250.5'), 'numeric cells must stay unformatted in CSV')
  assert.ok(csv.includes('9800.75'), 'currency cells must stay unformatted in CSV')
  assert.ok(!csv.includes('R$'), 'CSV must not include locale currency symbol')
})

test('500 rows filter, sort, and paginate smoothly within budget', () => {
  const cols: DataTableColumn[] = Array.from({ length: 10 }, (_, i) => ({
    key: `c${String(i)}`,
    label: `Col ${String(i)}`,
    type: i % 2 === 0 ? 'text' : 'number',
  }))
  const rows500: DataTableRow[] = Array.from({ length: 500 }, (_, r) => {
    const row: DataTableRow = {}

    for (let c = 0; c < 10; c += 1) {
      row[`c${String(c)}`] = c % 2 === 0 ? `Registro ${String(r)}` : (r * 37) % 1000
    }

    return row
  })

  const start = performance.now()
  const filtered = filterDataTableRows(rows500, cols, 'registro', undefined, 'pt-BR')
  const sorted = sortDataTableRows(filtered, cols, { column: 1, direction: 'desc' }, 'pt-BR')
  const page = paginateDataTableRows(sorted, 1)
  const elapsedMs = performance.now() - start

  assert.equal(filtered.length, 500)
  assert.equal(page.items.length, 50)
  assert.equal(page.pageCount, 10)
  assert.ok(elapsedMs < 250, `Expected 500-row pipeline < 250ms, got ${elapsedMs.toFixed(2)}ms`)
})
