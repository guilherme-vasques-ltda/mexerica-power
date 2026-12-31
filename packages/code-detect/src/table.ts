import type { LineScan } from './blocks.ts'

const MAX_LINE = 2000
const HEADER_CELL = /^"?[\p{L}_][^"]{0,39}"?$/u
// A number, a date, a time, an amount, an e-mail, an address or a yes or no: what a table's column holds.
const TYPED =
  /^"?(?:[-+]?(?:[A-Z]{0,3}[$€£] ?)?\d[\d.,]*%?|\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}(?:[T ][\d:.]+Z?)?|\d{1,2}:\d{2}(?::\d{2})?|[^\s@"]+@[^\s@"]+\.\w+|https?:\/\/\S+|true|false)"?$/i

/** The cells of one line, or undefined when a quote stays open. */
function cells(line: string, separator: string): string[] | undefined {
  const out: string[] = []
  let quoted = false
  let from = 0

  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') quoted = !quoted
    else if (line[i] === separator && !quoted) {
      out.push(line.slice(from, i))
      from = i + 1
    }
  }
  if (quoted) return
  out.push(line.slice(from))

  return out
}

function readRow(written: string | undefined, separator: string): string[] | undefined {
  const line = (written ?? '').replace(/\r$/, '')

  // A sentence puts a space after its commas; a table does not.
  if (!line.trim() || line.length > MAX_LINE) return
  if (separator !== '\t' && /[,;] /.test(line.replace(/"[^"]*"/g, '""'))) return

  return cells(line, separator)
}

function headerOf(line: string | undefined, separator: string): string[] | undefined {
  const header = readRow(line, separator)

  if (!header || header.length < (separator === '\t' ? 2 : 3)) return
  if (!header.every((cell) => HEADER_CELL.test(cell)) || new Set(header).size < header.length)
    return

  return header
}

function rowsOf(lines: string[], from: number, separator: string): number {
  const read = (i: number) => readRow(lines[i], separator)
  const header = headerOf(lines[from], separator)

  if (!header) return 0
  const first = [read(from + 1), read(from + 2)]

  // Decided by the first rows alone, so a table being written never goes back to text.
  if (first.some((row) => row?.length !== header.length)) return 0
  const typed = header.some((_, column) => first.every((row) => TYPED.test(row?.[column] ?? '')))

  if (!typed && !(separator === '\t' && header.length >= 3)) return 0
  let end = from + 3

  while (end < lines.length && read(end)?.length === header.length) end++

  return end - from
}

/** How many lines from `from` are one table of values set apart by commas, semicolons or tabs, if any. */
function tableLines(separators: string[]) {
  return (lines: string[], from: number): LineScan => {
    for (const separator of separators) {
      const count = rowsOf(lines, from, separator)

      if (count) return { count, next: from + count }
    }
    // While its first rows are still being written, a header alone is not yet decided.
    const undecided = lines.length - from < 4 && separators.some((it) => headerOf(lines[from], it))

    return { count: 0, next: undecided ? lines.length : from + 1 }
  }
}

export const csvLines = tableLines([',', ';'])
export const tsvLines = tableLines(['\t'])
