// Read workflow results from the server without guessing missing or ambiguous values.
import type {
  WorkflowProof,
  WorkflowProofOrigin,
  WorkflowReceipt,
  WorkflowStage,
  WorkflowVerdict,
  WorkflowVerdictChange,
  WorkflowVerdictItem,
  WorkflowVerdictSnapshot,
} from './model.ts'

const RECORD = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
const text = (value: unknown): value is string => typeof value === 'string'
const nonEmpty = (value: unknown): value is string => text(value) && value.trim().length > 0
const nonNegative = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

export function parseOrigin(value: unknown): WorkflowProofOrigin | undefined {
  const row = RECORD(value)

  return row && nonEmpty(row.stageKey) && nonNegative(row.attempt) && nonNegative(row.round)
    ? { stageKey: row.stageKey, attempt: row.attempt, round: row.round }
    : undefined
}

function completion(value: unknown): Pick<WorkflowReceipt, 'completion'> {
  return value === 'confirmed' || value === 'late' ? { completion: value } : {}
}

export function parseProof(value: unknown, stageKey: string | undefined): WorkflowProof | null {
  const row = RECORD(value)

  if (!row || !stageKey || row.stageKey !== stageKey) return null
  const { status } = row

  if (status === 'missing' || status === 'skipped' || status === 'unverified')
    return { stageKey, status }
  const origin = parseOrigin(row)

  if (!origin || (status !== 'recorded' && status !== 'empty' && status !== 'withheld')) return null

  return { ...origin, status, ...completion(row.completion) }
}

function parseItem(value: unknown): WorkflowVerdictItem | null {
  const item = RECORD(value)

  if (!item || !nonEmpty(item.item) || !nonEmpty(item.state)) return null

  return text(item.reason)
    ? { item: item.item, state: item.state, reason: item.reason }
    : { item: item.item, state: item.state }
}

function parseSnapshot(value: unknown): WorkflowVerdictSnapshot | null {
  const snapshot = RECORD(value)

  if (
    !snapshot ||
    !text(snapshot.recordedAt) ||
    (snapshot.parse !== 'ok' && snapshot.parse !== 'contract_violation') ||
    !text(snapshot.outcome) ||
    !Array.isArray(snapshot.items)
  )
    return null
  const items = snapshot.items.flatMap((entry: unknown) => {
    const item = parseItem(entry)

    return item ? [item] : []
  })

  if (items.length !== snapshot.items.length) return null

  return {
    recordedAt: snapshot.recordedAt,
    parse: snapshot.parse,
    outcome: snapshot.outcome,
    items,
  }
}

const CHANGE_KINDS = new Set(['added', 'removed', 'changed', 'unchanged'])

function parseChange(value: unknown): WorkflowVerdictChange | null {
  const change = RECORD(value)

  if (
    !change ||
    !nonEmpty(change.item) ||
    !(change.from === null || text(change.from)) ||
    !(change.to === null || text(change.to)) ||
    !text(change.kind) ||
    !CHANGE_KINDS.has(change.kind)
  )
    return null

  return {
    item: change.item,
    from: change.from,
    to: change.to,
    kind: change.kind as WorkflowVerdictChange['kind'],
  }
}

export function parseVerdict(value: unknown): WorkflowVerdict | null {
  if (value === null || value === undefined) return null
  const record = RECORD(value)

  if (!record || !Array.isArray(record.changes)) return null
  const snapshot = parseSnapshot(record)
  const changes = record.changes.flatMap((entry: unknown) => {
    const change = parseChange(entry)

    return change ? [change] : []
  })

  if (!snapshot || changes.length !== record.changes.length) return null
  const previous = record.previous === undefined ? undefined : parseSnapshot(record.previous)

  if (record.previous !== undefined && !previous) return null

  return { ...snapshot, changes, ...(previous ? { previous } : {}) }
}

export function parseReceipts(value: unknown, stages: WorkflowStage[]): WorkflowReceipt[] {
  if (!Array.isArray(value)) return []

  return stages.flatMap((stage): WorkflowReceipt[] => {
    if (stage.kind !== 'agent_step') return []
    const stageKey = stage.key
    const rows = value.filter((row: unknown) => RECORD(row)?.stageKey === stageKey)
    const row = rows.length === 1 ? RECORD(rows[0]) : null

    if (!row || !text(row.at) || !Number.isFinite(Date.parse(row.at))) return []
    const { at, status, output } = row
    const base = { stageKey, at, ...parseOrigin(row), ...completion(row.completion) }

    if (status === 'recorded' && nonEmpty(output))
      return [
        {
          ...base,
          status,
          output,
          ...(row.guidedRetry === true && row.completion === undefined
            ? {
                guidedRetry: true,
                ...(row.salesCorrection === true ? { salesCorrection: true } : {}),
              }
            : {}),
        },
      ]
    if (status === 'withheld' || status === 'empty') return [{ ...base, status, output: null }]

    return []
  })
}
