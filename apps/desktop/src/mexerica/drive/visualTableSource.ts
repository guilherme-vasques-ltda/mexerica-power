/** A table line. `raw` is its source, dropped once one of its cells changes. */
export type Row = { eol: string; raw?: string; cells: string[] }
export type Table = {
  indent: string
  lead: boolean
  trail: boolean
  header: Row
  divider: Row
  rows: Row[]
}
export type Align = 'start' | 'center' | 'end'

const escaped = (line: string, at: number) => {
  let slashes = 0

  while (line[at - 1 - slashes] === '\\') slashes += 1

  return slashes % 2 === 1
}

function splitRow(line: string) {
  const text = line.trim()
  const parts: string[] = []
  let from = 0

  for (let at = 0; at < text.length; at++)
    if (text[at] === '|' && !escaped(text, at)) {
      parts.push(text.slice(from, at))
      from = at + 1
    }
  parts.push(text.slice(from))
  const lead = parts.length > 1 && parts[0] === ''
  const trail = parts.length > 1 && parts.at(-1) === ''

  return {
    pipes: parts.length > 1,
    lead,
    trail,
    cells: parts.slice(lead ? 1 : 0, trail ? -1 : parts.length),
  }
}

// Each pipe of a cell carries one escaping backslash in the source.
export const unescapeCell = (cell: string) => cell.trim().replaceAll(/\\\|/g, '|')

export function escapeCell(value: string) {
  const parts = value
    .replaceAll(/\r\n|\r|\n/g, ' ')
    .trim()
    .split('|')

  // A pipe needs an odd number of backslashes before it to stay inside its cell.
  return parts
    .map((part, at) => {
      if (at === parts.length - 1) return part

      return escaped(part, part.length) ? `${part}\\\\` : `${part}\\`
    })
    .join('|')
}

/** Null when the table cannot be shown cell by cell without losing or guessing something. */
export function parseTable(text: string): Table | null {
  const parts = text.split(/(\r?\n)/)
  const lines = parts.filter((_, at) => at % 2 === 0)
  const indent = /^[ \t]*/.exec(lines[0] ?? '')?.[0] ?? ''

  if (lines.length < 2 || indent.length > 3 || indent.includes('\t')) return null
  if (lines.some((line) => /^[ \t]*(?:[#<>]|```|~~~)/.test(line))) return null
  const split = lines.map(splitRow)

  if (split.some((row) => !row.pipes)) return null
  const rows = split.map((row, at) => ({
    eol: at ? (parts[at * 2 - 1] ?? '\n') : '',
    raw: lines[at] ?? '',
    cells: row.cells.map(unescapeCell),
  }))
  const [header, divider, ...body] = rows
  const width = header?.cells.length ?? 0

  if (!header || !divider || !width || divider.cells.length !== width) return null
  if (!divider.cells.every((cell) => /^:?-+:?$/.test(cell))) return null
  if (body.some((row) => row.cells.length > width)) return null
  const { lead, trail } = split[0] ?? {}

  return { indent, lead, trail, header, divider, rows: body }
}

function writeRow(table: Table, row: Row) {
  if (row.raw !== undefined) return row.raw
  const cells = table.header.cells.map((_, at) => escapeCell(row.cells[at] ?? ''))
  const first = cells[0] ?? ''
  // Without its outer pipe, such a line would be read as something else.
  const lead = table.lead || !first || /^(?:[-*+#<>]|\d{1,9}[.)]|```|~~~)/.test(first)
  const trail = table.trail || !cells.at(-1) || cells.length === 1

  return `${table.indent}${lead ? '| ' : ''}${cells.join(' | ')}${trail ? ' |' : ''}`
}

export const writeTable = (table: Table) =>
  [table.header, table.divider, ...table.rows].map((row) => row.eol + writeRow(table, row)).join('')

export const columnName = (header: Row, column: number) => header.cells[column]?.trim() ?? ''

export function alignment(cell: string): Align {
  if (!cell.endsWith(':')) return 'start'

  return cell.startsWith(':') ? 'center' : 'end'
}

const changed = (row: Row, cells: string[]): Row => ({ eol: row.eol, cells })

/** Row -1 is the header. */
export function setCell(table: Table, row: number, column: number, value: string): Table {
  const set = (target: Row) =>
    changed(
      target,
      table.header.cells.map((_, at) => (at === column ? value : (target.cells[at] ?? ''))),
    )

  return row < 0
    ? { ...table, header: set(table.header) }
    : { ...table, rows: table.rows.map((target, at) => (at === row ? set(target) : target)) }
}

export function addRow(table: Table, at: number, eol: string): Table {
  const row: Row = { eol, cells: table.header.cells.map(() => '') }

  return { ...table, rows: [...table.rows.slice(0, at), row, ...table.rows.slice(at)] }
}

export const removeRow = (table: Table, at: number): Table => ({
  ...table,
  rows: table.rows.filter((_, index) => index !== at),
})

function reshape(table: Table, cellsOf: (row: Row, divider: boolean) => string[]): Table {
  return {
    ...table,
    header: changed(table.header, cellsOf(table.header, false)),
    divider: changed(table.divider, cellsOf(table.divider, true)),
    rows: table.rows.map((row) => changed(row, cellsOf(row, false))),
  }
}

export function addColumn(table: Table, at: number): Table {
  const width = table.header.cells.length

  return reshape(table, (row, divider) => {
    const cells = Array.from({ length: width }, (_, index) => row.cells[index] ?? '')

    cells.splice(at, 0, divider ? '---' : '')

    return cells
  })
}

export function removeColumn(table: Table, column: number): Table {
  const width = table.header.cells.length

  if (width < 2) return table

  return reshape(table, (row) =>
    Array.from({ length: width }, (_, index) => row.cells[index] ?? '').filter(
      (_, index) => index !== column,
    ),
  )
}

/** Cells copied from a spreadsheet: tab separated, with quotes around a cell that has line breaks. */
export function spreadsheetCells(text: string): string[][] {
  const grid: string[][] = [[]]
  let at = 0
  const take = (pattern: RegExp) => {
    pattern.lastIndex = at
    const found = pattern.exec(text)?.[0]

    at += found?.length ?? 0

    return found
  }

  for (;;) {
    const quoted = take(/"(?:[^"]|"")*"(?![^\t\r\n])/y)
    const value = quoted ? quoted.slice(1, -1).replaceAll('""', '"') : (take(/[^\t\r\n]*/y) ?? '')

    grid.at(-1)?.push(value.replaceAll(/\r\n|\r|\n/g, ' '))
    const end = take(/\t|\r\n|\r|\n/y)

    // A last line break ends the last row, it does not start another one.
    if (!end || (end !== '\t' && at >= text.length)) return grid
    if (end !== '\t') grid.push([])
  }
}

/** Fills the table from a cell, growing it as needed. */
export function fillCells(
  table: Table,
  row: number,
  column: number,
  grid: string[][],
  eol: string,
): Table {
  let next = table
  const wide = Math.max(...grid.map((line) => line.length))

  while (next.header.cells.length < column + wide) next = addColumn(next, next.header.cells.length)
  while (next.rows.length < row + grid.length) next = addRow(next, next.rows.length, eol)
  grid.forEach((line, down) => {
    line.forEach((value, across) => {
      next = setCell(next, row + down, column + across, value)
    })
  })

  return next
}
