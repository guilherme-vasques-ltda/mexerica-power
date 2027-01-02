import { createHash } from 'node:crypto'

export type {
  BotDataOp,
  BotDataView,
  SavedRecord,
  Usage,
} from '../../../src/mexerica/bot-data/records.ts'

export type Dataset = {
  id: string
  name: string
  source: string
  unit: string
  labels: Record<string, string>
}
export type Right = 'read' | 'save' | 'correct' | 'export' | 'preview' | 'remove' | 'recover'
export type Context = {
  server: string
  owner: string
  actor: string
  team: string
  bot: string
  device: string
  runtime: string
  conversation: string
  turn: string
  revision: number
  purpose: string
  supported: boolean
  privateTurn: boolean
  privateContinuity: boolean
  sourceReady: boolean
  datasets: Dataset[]
  permissions: readonly Right[]
}

/** A refusal in our own words; anything else may carry a path or a system message. */
export class BotDataRefusal extends Error {}

export function requireValue(value: unknown): asserts value {
  if (!value) throw new BotDataRefusal('Local data unavailable')
}

export function digest(...parts: string[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}

export function describeDataset(d: Dataset) {
  const labels = Object.entries(d.labels).sort(([a], [b]) => a.localeCompare(b, 'en'))

  requireValue(
    labels.length <= 1000 &&
      labels.every(
        ([key, label]) =>
          key.length > 0 && key.length <= 64 && typeof label === 'string' && label.length <= 160,
      ),
  )

  return JSON.stringify({
    id: d.id,
    source: d.source,
    unit: d.unit,
    name: d.name,
    labels: Object.fromEntries(labels),
  })
}

/** Whether `schema` is `stored` itself or only adds labels to it. */
export function extendsDataset(stored: unknown, schema: string) {
  if (stored === schema) return true
  if (typeof stored !== 'string') return false
  const { labels: before, ...old } = JSON.parse(stored) as Dataset
  const { labels: after, ...next } = JSON.parse(schema) as Dataset

  return (
    JSON.stringify(old) === JSON.stringify(next) &&
    Object.entries(before).every(
      ([key, label]) => Object.hasOwn(after, key) && after[key] === label,
    )
  )
}

function day(value: unknown): asserts value is string {
  requireValue(
    typeof value === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 10) === value,
  )
}

type Request =
  | { op: 'list' }
  | { op: 'describe' | 'preview'; dataset: string }
  | { op: 'query' | 'sum' | 'export'; dataset: string; from: string; to: string }
  | {
      op: 'save' | 'correct'
      dataset: string
      key: string
      date: string
      value: number
      expected: number
    }

export function parseRequest(input: unknown): Request {
  requireValue(input && typeof input === 'object' && !Array.isArray(input))
  const args = input as Record<string, unknown>
  const { op, dataset, key, date, value, expected } = args
  const only = (...names: string[]) =>
    requireValue(Object.keys(args).every((k) => k === 'op' || names.includes(k)))

  if (op === 'list') {
    only()

    return { op }
  }
  requireValue(typeof dataset === 'string' && dataset.length <= 64)
  if (op === 'describe' || op === 'preview') {
    only('dataset')

    return { op, dataset }
  }
  if (op === 'query' || op === 'sum' || op === 'export') {
    only('dataset', 'from', 'to')
    const { from = '0000-01-01', to = '9999-12-31' } = args

    day(from)
    day(to)
    requireValue(from <= to)

    return { op, dataset, from, to }
  }
  requireValue(op === 'save' || op === 'correct')
  only('dataset', 'key', 'date', 'value', 'expected')
  day(date)
  requireValue(
    typeof key === 'string' &&
      key.length <= 64 &&
      typeof value === 'number' &&
      Number.isSafeInteger(value) &&
      Math.abs(value) <= 1e9 &&
      typeof expected === 'number' &&
      Number.isSafeInteger(expected) &&
      (op === 'save' ? expected === 0 : expected > 0),
  )

  return { op, dataset, key, date, value, expected }
}
