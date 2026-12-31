import { scanJson } from '../../../../../packages/code-detect/src/json.ts'

/** Data as it was written: numbers stay text, names may repeat and keep their order. */
export type DataNode =
  | { kind: 'value'; text: string; bare?: boolean }
  | { kind: 'list'; items: DataNode[]; of?: string }
  | { kind: 'group'; entries: [name: string, value: DataNode][] }

const SPACE = /[ \t\r\n]/

export const isNested = (node: DataNode | undefined): node is DataNode =>
  node !== undefined && node.kind !== 'value'

export const sizeOf = (node: DataNode): number =>
  node.kind === 'list' ? node.items.length : node.kind === 'group' ? node.entries.length : 0

/** Where each JSON value of the block starts and ends, or none when any of it is not JSON. */
function jsonValues(source: string): [number, number][] {
  const values: [number, number][] = []
  let at = 0

  for (;;) {
    while (at < source.length && SPACE.test(source.charAt(at))) at++
    if (at >= source.length) return values
    const char = source.charAt(at)
    const scan = char === '{' || char === '[' ? scanJson(source, at) : undefined

    if (scan?.status !== 'ok') return []
    values.push([at, scan.end])
    at = scan.end
  }
}

export const isJson = (source: string): boolean => jsonValues(source).length > 0

/** Reads text already known to be JSON. */
function readJson(source: string, start: number): DataNode {
  let at = start
  const skip = () => {
    while (SPACE.test(source.charAt(at)) || source.charAt(at) === ',' || source.charAt(at) === ':')
      at++
  }
  const word = (): string => {
    const from = at++

    while (source.charAt(at) !== '"') at += source.charAt(at) === '\\' ? 2 : 1
    at++
    try {
      return String(JSON.parse(source.slice(from, at)))
    } catch {
      return source.slice(from + 1, at - 1)
    }
  }
  const read = (): DataNode => {
    skip()
    const char = source.charAt(at)

    if (char === '"') return { kind: 'value', text: word() }
    if (char === '{') {
      const entries: [string, DataNode][] = []

      at++
      skip()
      while (source.charAt(at) !== '}') {
        entries.push([word(), read()])
        skip()
      }
      at++

      return { kind: 'group', entries }
    }
    if (char === '[') {
      const items: DataNode[] = []

      at++
      skip()
      while (source.charAt(at) !== ']') {
        items.push(read())
        skip()
      }
      at++

      return { kind: 'list', items }
    }
    const from = at

    while (at < source.length && /[-+.\w]/.test(source.charAt(at))) at++

    return { kind: 'value', text: source.slice(from, at), bare: true }
  }

  return read()
}

/** One value, or a list when the block has one value after another. */
export function parseJson(source: string): DataNode | null {
  const items = jsonValues(source).map(([start]) => readJson(source, start))

  return items.length > 1 ? { kind: 'list', items } : (items[0] ?? null)
}

/** The cells of a file with values set apart by commas, semicolons or tabs. */
export function parseTable(source: string): string[][] {
  const first = source.slice(0, source.search(/\r?\n|$/)).replace(/"[^"]*"/g, '')
  const count = (mark: string) => first.split(mark).length
  const separator = [';', '\t'].reduce(
    (best, mark) => (count(mark) > count(best) ? mark : best),
    ',',
  )
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const endCell = () => {
    row.push(cell)
    cell = ''
  }
  const endRow = () => {
    endCell()
    if (row.length > 1 || row[0]) rows.push(row)
    row = []
  }

  for (let i = 0; i < source.length; i++) {
    const char = source.charAt(i)

    if (quoted) {
      if (char !== '"') cell += char
      else if (source.charAt(i + 1) === '"') cell += source.charAt(i++)
      else quoted = false
    } else if (char === '"' && !cell) quoted = true
    else if (char === separator) endCell()
    else if (char === '\n') endRow()
    else if (char !== '\r' || source.charAt(i + 1) !== '\n') cell += char
  }
  endRow()

  return rows
}

export type DataTable = { columns: string[]; rows: (DataNode | undefined)[][] }

const MAX_COLUMNS = 24

/** A list whose items have mostly the same names, as a table; null when it reads better as a list. */
export function asTable(items: DataNode[]): DataTable | null {
  if (items.length < 2) return null
  const columns = new Map<string, number>()
  const rows: (DataNode | undefined)[][] = []

  for (const item of items) {
    if (item.kind !== 'group') return null
    const row: (DataNode | undefined)[] = []

    for (const [name, value] of item.entries) {
      const column = columns.get(name) ?? columns.size

      if (column >= MAX_COLUMNS || row[column] !== undefined) return null
      columns.set(name, column)
      row[column] = value
    }
    rows.push(row)
  }
  const enough = columns.size / 2

  if (columns.size < 2 || items.some((item) => sizeOf(item) < enough)) return null

  return { columns: [...columns.keys()], rows }
}
