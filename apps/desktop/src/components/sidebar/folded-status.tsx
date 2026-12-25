import type { Item } from './types'

export function foldedStatus(rows: Item[]) {
  for (const indicator of ['error', 'turn', 'background'] as const) {
    const row = rows.find((item) => item.foldedIndicator === indicator && item.foldedStatus != null)

    if (row) return row.foldedStatus
  }

  return null
}
