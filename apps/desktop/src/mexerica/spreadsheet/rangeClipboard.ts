import { escapeHtml, writeRichTableToClipboard } from '../chat-ui/tableClipboard.ts'

import type { XlsxSheet } from '../../lib/xlsxXml.ts'
import type { TableClipboardPayload } from '../chat-ui/tableClipboard.ts'

export type CellAddress = { row: number; column: number }
export type CellSelection = { anchor: CellAddress; focus: CellAddress }

const MAX_CELLS = 10_000
const MAX_CHARACTERS = 1_000_000
const FORMULA_PREFIX = /^[=+\-@＝＋－＠]/
const DECIMAL = /^[+-]?[\d.,]+(?:e[+-]?\d+)?$/i
// "-1.234,56", as a Portuguese CSV writes it.
const GROUPED = /^[+-]?\d{1,3}(?:\.\d{3})+(?:,\d+)?$/

export function selectionBounds({ anchor, focus }: CellSelection) {
  return {
    firstRow: Math.min(anchor.row, focus.row),
    lastRow: Math.max(anchor.row, focus.row),
    firstColumn: Math.min(anchor.column, focus.column),
    lastColumn: Math.max(anchor.column, focus.column),
  }
}

function safeCell(value: string): string {
  // Spreadsheet apps can ignore leading whitespace or invisible characters.
  const start = value.replace(/^[\s\p{Cc}\p{Cf}]+/u, '')

  const numeric =
    GROUPED.test(start) || (DECIMAL.test(start) && Number.isFinite(Number(start.replace(',', '.'))))

  return !numeric && (FORMULA_PREFIX.test(start) || /^[\t\r\n]/.test(value)) ? `'${value}` : value
}

function tsvCell(value: string): string {
  return /["\t\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value
}

export function spreadsheetRange(
  sheet: XlsxSheet,
  selection: CellSelection,
): TableClipboardPayload | null {
  const { firstRow, lastRow, firstColumn, lastColumn } = selectionBounds(selection)
  const height = lastRow - firstRow + 1
  const width = lastColumn - firstColumn + 1

  if (
    firstRow < 0 ||
    firstColumn < 0 ||
    lastRow >= sheet.rows.length ||
    lastColumn >= sheet.columns ||
    height * width > MAX_CELLS
  )
    return null

  const text: string[] = []
  const html: string[] = []
  let characters = 0

  for (let r = firstRow; r <= lastRow; r++) {
    const cells: string[] = []

    for (let c = firstColumn; c <= lastColumn; c++) {
      const value = sheet.rows[r][c] ?? ''

      characters += value.length
      if (characters > MAX_CHARACTERS) return null
      cells.push(safeCell(value))
    }

    text.push(cells.map(tsvCell).join('\t'))
    const htmlCells = cells.map((value) => `<td>${escapeHtml(value)}</td>`).join('')

    html.push(`<tr>${htmlCells}</tr>`)
  }

  return {
    text: text.join('\n'),
    html: `<meta charset="utf-8"><table style="white-space:pre-wrap"><tbody>${html.join('')}</tbody></table>`,
  }
}

export async function copySpreadsheetRange(sheet: XlsxSheet, selection: CellSelection) {
  const range = spreadsheetRange(sheet, selection)

  if (!range) return false
  await writeRichTableToClipboard(range.text, range.html)

  return true
}
