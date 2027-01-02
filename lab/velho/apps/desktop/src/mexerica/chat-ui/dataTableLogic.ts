import { isSafeUrl } from '@mexerica/chat-ui'
import { tableDataToMarkdown, tableDataToTSV } from 'streamdown'

import { locale } from '../../i18n/index.ts'

import { foldForSearch } from '../search/inboxMatch.ts'

import { formatAsOf } from './infoCardFormat.ts'
import {
  compareTableValues,
  parseSortableIsoDate,
  parseSortableNumber,
  safeTableDataToCsv,
} from './tableSort.ts'

import type { SortState } from './tableSort.ts'
import type {
  DataTableAlignment,
  DataTableCell,
  DataTableColumn,
  DataTableRow,
} from '@mexerica/chat-ui'
import type { TableData } from 'streamdown'

export const DATA_TABLE_PAGE_SIZE = 50

export type DataTableExportFormat = 'md' | 'tsv' | 'csv'

export type FormattedCell =
  | { kind: 'empty'; text: string }
  | { kind: 'text'; text: string }
  | { kind: 'link'; label: string; url: string }

const NUMERIC_TYPES = new Set<DataTableColumn['type']>(['number', 'currency', 'percent'])

export function isNumericColumn(col: DataTableColumn): boolean {
  return NUMERIC_TYPES.has(col.type)
}

export function columnAlignment(col: DataTableColumn): DataTableAlignment {
  if (col.align) return col.align

  return isNumericColumn(col) ? 'right' : 'left'
}

function isHttpsUrl(raw: string): boolean {
  if (!isSafeUrl(raw)) return false
  try {
    return new URL(raw).protocol === 'https:'
  } catch {
    return false
  }
}

function formatNumber(value: number, language: string): string {
  return new Intl.NumberFormat(language).format(value)
}

function formatCurrency(value: number, currency: string | undefined, language: string): string {
  if (currency) {
    try {
      return new Intl.NumberFormat(language, { style: 'currency', currency }).format(value)
    } catch {
      // Fall back to standard decimal formatting if the currency code is not supported.
    }
  }

  return new Intl.NumberFormat(language, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value)
}

function formatPercent(value: number, language: string): string {
  return `${new Intl.NumberFormat(language, { maximumFractionDigits: 2 }).format(value)}%`
}

/** Formats one cell for display in the app's language; link columns allow only safe `https:` URLs. */
export function formatCellDisplay(
  cell: DataTableCell | undefined,
  col: DataTableColumn,
  currency?: string,
  language: string = locale,
): FormattedCell {
  if (cell === null || cell === undefined) return { kind: 'empty', text: '—' }
  if (typeof cell === 'object') {
    return isHttpsUrl(cell.url)
      ? { kind: 'link', label: cell.label, url: cell.url }
      : { kind: 'text', text: cell.label }
  }
  if (col.type === 'link' && typeof cell === 'string') {
    return isHttpsUrl(cell)
      ? { kind: 'link', label: cell, url: cell }
      : { kind: 'text', text: cell }
  }
  if (col.type === 'number' && typeof cell === 'number') {
    return { kind: 'text', text: formatNumber(cell, language) }
  }
  if (col.type === 'currency' && typeof cell === 'number') {
    return { kind: 'text', text: formatCurrency(cell, currency, language) }
  }
  if (col.type === 'percent' && typeof cell === 'number') {
    return { kind: 'text', text: formatPercent(cell, language) }
  }
  if (col.type === 'date' && typeof cell === 'string') {
    return { kind: 'text', text: formatAsOf(cell, language) }
  }
  if (typeof cell === 'string' && cell.trim() === '') return { kind: 'empty', text: '—' }

  return { kind: 'text', text: String(cell) }
}

/** Unformatted raw string for CSV export: numbers stay locale-independent (no currency/thousands). */
export function formatCellForCsv(cell: DataTableCell | undefined): string {
  if (cell === null || cell === undefined) return ''
  if (typeof cell === 'number') return String(cell)
  if (typeof cell === 'boolean') return String(cell)
  if (typeof cell === 'object') return cell.url

  return cell
}

function cellTextForSearch(
  cell: DataTableCell | undefined,
  col: DataTableColumn,
  currency: string | undefined,
  language: string,
): string {
  if (cell === null || cell === undefined) return ''
  const formatted = formatCellDisplay(cell, col, currency, language)
  const display = formatted.kind === 'link' ? `${formatted.label} ${formatted.url}` : formatted.text

  return typeof cell === 'number' ? `${display} ${String(cell)}` : display
}

/** Match the displayed text without requiring the same accents or capitals. */
export function filterDataTableRows(
  rows: readonly DataTableRow[],
  columns: readonly DataTableColumn[],
  query: string,
  currency?: string,
  language: string = locale,
): DataTableRow[] {
  const needle = foldForSearch(query)

  if (!needle) return [...rows]

  return rows.filter((row) =>
    columns.some((col) =>
      foldForSearch(cellTextForSearch(row[col.key], col, currency, language)).includes(needle),
    ),
  )
}

function isEmptyCell(cell: DataTableCell | undefined): boolean {
  if (cell === null || cell === undefined) return true
  if (typeof cell === 'string') return cell.trim() === ''

  return false
}

function cellToSortString(cell: DataTableCell): string {
  if (cell === null) return ''
  if (typeof cell === 'object') return cell.label

  return String(cell)
}

function compareTypedCells(
  a: DataTableCell,
  b: DataTableCell,
  col: DataTableColumn,
  language: string,
): number {
  if (isNumericColumn(col)) {
    const numA = typeof a === 'number' ? a : typeof a === 'string' ? parseSortableNumber(a) : null
    const numB = typeof b === 'number' ? b : typeof b === 'string' ? parseSortableNumber(b) : null

    if (numA !== null && numB !== null) return numA - numB
  }
  if (col.type === 'date') {
    const dateA = typeof a === 'string' ? parseSortableIsoDate(a) : null
    const dateB = typeof b === 'string' ? parseSortableIsoDate(b) : null

    if (dateA !== null && dateB !== null) return dateA - dateB
  }
  if (col.type === 'link') {
    const labelA = cellToSortString(a)
    const labelB = cellToSortString(b)

    return labelA.localeCompare(labelB, language, { numeric: true, sensitivity: 'base' })
  }
  if (typeof a === 'number' && typeof b === 'number') return a - b

  return compareTableValues(cellToSortString(a), cellToSortString(b))
}

/** Sorts rows by the selected column type, always keeping null/empty cells at the bottom. */
export function sortDataTableRows(
  rows: readonly DataTableRow[],
  columns: readonly DataTableColumn[],
  sort: SortState,
  language: string = locale,
): DataTableRow[] {
  if (!sort) return [...rows]
  const col = columns[sort.column]

  if (!col) return [...rows]
  const factor = sort.direction === 'asc' ? 1 : -1

  return rows
    .map((row, index) => ({ row, index, cell: row[col.key] }))
    .sort((left, right) => {
      const emptyL = isEmptyCell(left.cell)
      const emptyR = isEmptyCell(right.cell)

      if (emptyL && emptyR) return left.index - right.index
      if (emptyL) return 1
      if (emptyR) return -1
      const cmp = compareTypedCells(left.cell!, right.cell!, col, language)

      return cmp !== 0 ? cmp * factor : left.index - right.index
    })
    .map((entry) => entry.row)
}

export function paginateDataTableRows<T>(
  rows: readonly T[],
  requestedPage: number,
  pageSize: number = DATA_TABLE_PAGE_SIZE,
): {
  items: T[]
  page: number
  pageCount: number
  start: number
  end: number
  total: number
} {
  const total = rows.length
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  const page = Math.min(Math.max(1, requestedPage), pageCount)
  const offset = (page - 1) * pageSize
  const items = rows.slice(offset, offset + pageSize)
  const start = total === 0 ? 0 : offset + 1
  const end = offset + items.length

  return { items, page, pageCount, start, end, total }
}

/** Builds serialized CSV (raw unformatted numbers + formula escaping), Markdown, or TSV. */
export function exportDataTable(
  columns: readonly DataTableColumn[],
  rows: readonly DataTableRow[],
  format: DataTableExportFormat,
  currency?: string,
  language: string = locale,
): string {
  const headers = columns.map((col) => col.label)

  if (format === 'csv') {
    const data: TableData = {
      headers,
      rows: rows.map((row) => columns.map((col) => formatCellForCsv(row[col.key]))),
    }

    return safeTableDataToCsv(data)
  }

  const displayData: TableData = {
    headers,
    rows: rows.map((row) =>
      columns.map((col) => {
        const formatted = formatCellDisplay(row[col.key], col, currency, language)

        if (formatted.kind === 'empty') return ''
        if (formatted.kind === 'link') {
          return format === 'md' ? `[${formatted.label}](${formatted.url})` : formatted.url
        }

        return formatted.text
      }),
    ),
  }

  return format === 'tsv' ? tableDataToTSV(displayData) : tableDataToMarkdown(displayData)
}
