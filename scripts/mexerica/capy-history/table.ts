// The table printed for the three histories.

import { OPENINGS } from './data.ts'

function column(value: string | number, width: number) {
  return String(value).padStart(width)
}

export function printTable(
  rows: {
    history: string
    p50: number
    p95: number
    calls: number | object
    chain: number | object
    bytes: number | object
    visible: number | object
  }[],
) {
  const header = [
    'history'.padEnd(12),
    column('openings', 8),
    column('p50 ms', 8),
    column('p95 ms', 8),
    column('calls', 7),
    column('chain', 7),
    column('bytes', 10),
    column('visible', 8),
  ].join('  ')

  console.log(header)
  console.log('-'.repeat(header.length))
  for (const row of rows) {
    console.log(
      [
        row.history.padEnd(12),
        column(OPENINGS, 8),
        column(row.p50, 8),
        column(row.p95, 8),
        column(typeof row.calls === 'number' ? row.calls : JSON.stringify(row.calls), 7),
        column(typeof row.chain === 'number' ? row.chain : JSON.stringify(row.chain), 7),
        column(typeof row.bytes === 'number' ? row.bytes : JSON.stringify(row.bytes), 10),
        column(typeof row.visible === 'number' ? row.visible : JSON.stringify(row.visible), 8),
      ].join('  '),
    )
  }
}
