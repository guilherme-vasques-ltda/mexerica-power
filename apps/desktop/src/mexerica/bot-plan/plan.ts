import { stripInvisibleChars } from '../../../../../packages/redaction/src/invisible-chars.ts'
import {
  CREDENTIAL_HIDDEN,
  carriesCredential,
} from '../../../../../packages/redaction/src/credential-cues.ts'
import { redactText } from '../../../../../packages/redaction/src/redact.ts'

export type PlanStatus = 'pending' | 'in_progress' | 'completed' | 'dropped'
/** `callId` is the first call made for the step, as the server saw it. */
export type PlanItem = { text: string; status: PlanStatus; callId?: string; checked?: StepCheck }

/** What the server itself saw prove a finished step: a command that ended well, or a file written. */
export type StepCheck = { kind: 'command' | 'file'; at: number }

export type PlanSnapshot = { items: readonly PlanItem[]; partial?: true }

export const PLAN_ITEM_LIMIT = 200
const LEGACY_PLAN_LIMIT = 50

/** A list saved by an older server at its limit may be incomplete. */
export function planIsPartial(value: unknown, length: number, legacy: boolean): true | undefined {
  return value === true ||
    length > PLAN_ITEM_LIMIT ||
    (legacy && value !== false && length === LEGACY_PLAN_LIMIT)
    ? true
    : undefined
}
export const PLAN_TEXT_LIMIT = 160

const STATUSES = new Map<string, PlanStatus>([
  ['pending', 'pending'],
  ['in_progress', 'in_progress'],
  ['completed', 'completed'],
  ['cancelled', 'dropped'],
  ['canceled', 'dropped'],
  ['skipped', 'dropped'],
  ['dropped', 'dropped'],
  ['deleted', 'dropped'],
])

/** Someone's words on one short line, with what looks like a secret hidden. */
export function planText(value: unknown): string {
  if (typeof value !== 'string') return ''
  const text = redactText(stripInvisibleChars(value))
    .replace(/[\p{Cc}\u2028\u2029]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  if (carriesCredential(text)) return CREDENTIAL_HIDDEN
  const letters = Array.from(text)

  return letters.length > PLAN_TEXT_LIMIT
    ? `${letters
        .slice(0, PLAN_TEXT_LIMIT - 1)
        .join('')
        .trimEnd()}…`
    : text
}

function planStatus(entry: Record<string, unknown>): PlanStatus | null {
  if (typeof entry.status === 'string') {
    return (
      STATUSES.get(
        entry.status
          .trim()
          .toLowerCase()
          .replace(/[\s-]+/g, '_'),
      ) ?? null
    )
  }
  if (typeof entry.completed === 'boolean') return entry.completed ? 'completed' : 'pending'

  return null
}

export function planEntry(value: unknown): PlanItem | null | 'blank' {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const entry = value as Record<string, unknown>
  const status = planStatus(entry)

  if (!status) return null
  const text = planText(entry.content ?? entry.step ?? entry.text)

  const callId = typeof entry.callId === 'string' && entry.callId ? entry.callId : undefined

  return text ? { text, status, ...(callId ? { callId } : {}) } : 'blank'
}

/**
 * The checklist a runtime's list tool carries, in the shape it was written
 * (`todos` for a to-do write, `plan` for a plan update, `items` for a to-do
 * list). Null when the input is not a list or holds anything it cannot read as
 * one: a step with no status or an unknown status is never guessed. An empty
 * list is a valid, cleared checklist.
 */
export function readPlan(input: unknown, legacy = false): PlanSnapshot | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const record = input as Record<string, unknown>
  const list = [record.todos, record.plan, record.items].find(Array.isArray)

  if (!list) return null
  const items: PlanItem[] = []

  const partial = planIsPartial(record.partial, list.length, legacy)

  for (const value of list.slice(0, PLAN_ITEM_LIMIT)) {
    const entry = planEntry(value)

    if (entry === null) return null
    if (entry !== 'blank') items.push(entry)
  }

  return { items, ...(partial ? { partial } : {}) }
}

export type PlanProgress = {
  /** Steps that count: the ones dropped do not. */
  total: number
  done: number
  /** 1-based position of the step being worked on, among the counted steps; null with nothing left. */
  step: number | null
  next: string | null
  finished: boolean
  partial?: true
}

export function planProgress(items: readonly PlanItem[], partial?: true): PlanProgress {
  const counted = items.filter((item) => item.status !== 'dropped')
  const done = counted.filter((item) => item.status === 'completed').length
  const index = counted.findIndex((item) => item.status === 'in_progress')
  const at = index >= 0 ? index : counted.findIndex((item) => item.status === 'pending')
  const next = at >= 0 ? counted.slice(at + 1).find((item) => item.status === 'pending') : undefined

  return {
    total: counted.length,
    done,
    step: at >= 0 ? at + 1 : null,
    next: next?.text ?? null,
    finished: !partial && counted.length > 0 && done === counted.length,
    ...(partial ? { partial } : {}),
  }
}
