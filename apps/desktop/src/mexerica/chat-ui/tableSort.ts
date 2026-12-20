import { tableDataToCSV } from 'streamdown'

import type { CSVSeparator, TableData } from 'streamdown'

export type SortDirection = 'asc' | 'desc'

export type SortState = {
  column: number
  direction: SortDirection
} | null

const FORMULA_PREFIX = /^[=+\-@\t\r]/
const CURRENCY_PREFIX = /^(?:R\$|US\$|[$€£¥])/
const PLAIN_NUMBER = /^[+-]?\d+(?:\.\d+)?$/
const US_THOUSANDS_NUMBER = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/
const EU_THOUSANDS_NUMBER = /^[+-]?\d{1,3}(?:\.\d{3})+(?:,\d+)?$/
const COMMA_DECIMAL_NUMBER = /^[+-]?\d+,\d+$/
const ISO_DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/
const ISO_DATE_TIME_PREFIX = /^(\d{4})-(\d{2})-(\d{2})[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?/
const ISO_TIMEZONE = /^(?:Z|[+-]\d{2}:?\d{2})?$/

/** Cycles sort state on header click: unsorted → ascending → descending → unsorted. */
export function nextSortState(current: SortState, column: number): SortState {
  if (current?.column !== column) return { column, direction: 'asc' }
  if (current.direction === 'asc') return { column, direction: 'desc' }

  return null
}

/** Parses numbers with dot or comma decimals, thousands separators, currency symbols, or %. */
export function parseSortableNumber(raw: string): number | null {
  let cleaned = raw.trim().replace(CURRENCY_PREFIX, '').trim()

  if (cleaned.endsWith('%')) cleaned = cleaned.slice(0, -1).trim()
  if (!cleaned) return null

  let normalized: string | null = null

  if (PLAIN_NUMBER.test(cleaned)) {
    normalized = cleaned
  } else if (US_THOUSANDS_NUMBER.test(cleaned)) {
    normalized = cleaned.replaceAll(',', '')
  } else if (EU_THOUSANDS_NUMBER.test(cleaned)) {
    normalized = cleaned.replaceAll('.', '').replace(',', '.')
  } else if (COMMA_DECIMAL_NUMBER.test(cleaned)) {
    normalized = cleaned.replace(',', '.')
  }

  if (normalized === null) return null
  const value = Number(normalized)

  return Number.isFinite(value) ? value : null
}

/** Parses ISO-8601 date/datetime strings into epoch milliseconds. */
export function parseSortableIsoDate(raw: string): number | null {
  const trimmed = raw.trim()
  let match = ISO_DATE_ONLY.exec(trimmed)

  if (!match) {
    match = ISO_DATE_TIME_PREFIX.exec(trimmed)
    if (!match || !ISO_TIMEZONE.test(trimmed.slice(match[0].length))) return null
  }

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])

  if (month < 1 || month > 12 || day < 1 || day > 31) return null

  // Validate real calendar date (reject out-of-range days).
  const check = new Date(Date.UTC(year, month - 1, day))

  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null
  }

  const parsed = Date.parse(trimmed.includes(' ') ? trimmed.replace(' ', 'T') : trimmed)

  return Number.isFinite(parsed) ? parsed : null
}

/** Compares two non-empty cell strings as ISO dates, numbers, or locale-aware text. */
export function compareTableValues(a: string, b: string): number {
  const dateA = parseSortableIsoDate(a)
  const dateB = parseSortableIsoDate(b)

  if (dateA !== null && dateB !== null) return dateA - dateB

  const numA = parseSortableNumber(a)
  const numB = parseSortableNumber(b)

  if (numA !== null && numB !== null) return numA - numB

  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
}

/** Returns row indices sorted by column values, keeping empty cells at the bottom. */
export function sortedRowIndices(values: readonly string[], direction: SortDirection): number[] {
  const entries = values.map((value, index) => ({ index, trimmed: value.trim() }))
  const factor = direction === 'asc' ? 1 : -1

  entries.sort((a, b) => {
    const emptyA = a.trimmed.length === 0
    const emptyB = b.trimmed.length === 0

    if (emptyA && emptyB) return a.index - b.index
    if (emptyA) return 1
    if (emptyB) return -1

    const cmp = compareTableValues(a.trimmed, b.trimmed)

    return cmp !== 0 ? cmp * factor : a.index - b.index
  })

  return entries.map((entry) => entry.index)
}

/** Neutralizes spreadsheet formula prefixes (=, +, -, @, tab, CR) in CSV cells. */
export function sanitizeCsvCell(value: string): string {
  return FORMULA_PREFIX.test(value) ? `'${value}` : value
}

/** Converts table data to CSV with formula-injection protection on every cell. */
export function safeTableDataToCsv(data: TableData, separator?: CSVSeparator): string {
  const sanitized: TableData = {
    headers: data.headers.map(sanitizeCsvCell),
    rows: data.rows.map((row) => row.map(sanitizeCsvCell)),
  }

  return tableDataToCSV(sanitized, separator)
}
