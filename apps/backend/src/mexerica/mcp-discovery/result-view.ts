const MAX_ROWS = 50
const MAX_PATH = 12
const MAX_KEY = 128
const MAX_WINDOW_BYTES = 20 * 1024
const REFERENCE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u
const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype'])

const VIEW_KEYS = new Set(['path', 'offset', 'limit', 'where', 'sum'])

const object = (value: unknown) =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
const field = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= MAX_KEY && !FORBIDDEN.has(value)
const whole = (value: unknown, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max
const scalar = (value: unknown) =>
  value === null ||
  typeof value === 'boolean' ||
  (typeof value === 'number' && Number.isFinite(value)) ||
  (typeof value === 'string' && value.length <= 256)

export const isResultReference = (value: unknown): value is string =>
  typeof value === 'string' && REFERENCE.test(value)

type Where = { field: string; equals: unknown }
export type ResultView = {
  path: string[]
  offset: number
  limit: number
  where?: Where
  sum?: string
}

function parseWhere(value: unknown): Where | undefined {
  const raw = object(value)

  if (raw && Object.keys(raw).length === 2 && field(raw.field) && scalar(raw.equals))
    return { field: raw.field, equals: raw.equals }
}

export function parseResultView(value: unknown): ResultView | undefined {
  const raw = object(value)

  if (!raw || Object.keys(raw).some((key) => !VIEW_KEYS.has(key))) return
  const { path, offset = 0, limit = 10, where, sum } = raw
  const condition = parseWhere(where)

  if (
    !Array.isArray(path) ||
    !path.length ||
    path.length > MAX_PATH ||
    !path.every(field) ||
    !whole(offset, 4096) ||
    !whole(limit, MAX_ROWS) ||
    (where !== undefined && !condition) ||
    (sum !== undefined && !field(sum))
  )
    return

  return { path, offset, limit, where: condition, sum }
}

function own(value: unknown, key: string): unknown {
  const record = object(value)

  return record && Object.hasOwn(record, key) ? record[key] : undefined
}

function remotePage(value: unknown) {
  const page = own(value, 'page')
  const cursor = own(value, 'nextCursor')
  const hasMore = own(value, 'hasMore')

  const more = hasMore === true || (typeof cursor === 'string' && cursor.length > 0)
  const ended = hasMore === false || cursor === null

  return {
    page: whole(page, Number.MAX_SAFE_INTEGER) ? page : null,
    nextPage: more ? 'reported' : ended ? 'none_reported' : 'unknown',
  }
}

export function resultWindow(data: unknown, view: ResultView) {
  const { path, offset, limit, where, sum } = view
  const list = path.reduce<unknown>(own, data)

  if (!Array.isArray(list)) return
  const matching = where
    ? list.filter((row: unknown) => own(row, where.field) === where.equals)
    : list
  let total: number | undefined

  if (sum !== undefined) {
    total = 0
    for (const row of matching) {
      const next = own(row, sum)

      if (typeof next !== 'number' || !Number.isFinite(next)) return
      const currentSize = Math.abs(total)
      const nextSize = Math.abs(next)
      const larger = Math.max(currentSize, nextSize)

      // Check remaining range before adding, so rounding cannot hide an overflow.
      if (
        larger > Number.MAX_SAFE_INTEGER ||
        (Math.sign(total) === Math.sign(next) &&
          Math.min(currentSize, nextSize) > Number.MAX_SAFE_INTEGER - larger)
      )
        return
      total += next
    }
  }
  const rows: unknown[] = []
  let bytes = 0

  for (const row of matching.slice(offset, offset + limit)) {
    bytes += Buffer.byteLength(JSON.stringify(row)) + 1
    if (bytes > MAX_WINDOW_BYTES) break
    rows.push(row)
  }
  if (limit && matching.length > offset && !rows.length) return

  return {
    source: 'one_remote_response',
    remotePage: remotePage(data),
    offset,
    shown: rows.length,
    total: list.length,
    matched: matching.length,
    nextOffset:
      rows.length > 0 && offset + rows.length < matching.length ? offset + rows.length : null,
    ...(total === undefined ? {} : { sum: total }),
    rows,
  }
}
