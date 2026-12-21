import { stripInvisibleChars } from '../../../../../packages/redaction/src/invisible-chars.ts'
import { redactText } from '../../../../../packages/redaction/src/redact.ts'

export type PlanStatus = 'pending' | 'in_progress' | 'completed' | 'dropped'
export type PlanItem = { text: string; status: PlanStatus }

export const PLAN_ITEM_LIMIT = 50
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

const HIDDEN = '[•••]'
const CREDENTIAL_CUES = [
  'senha',
  'password',
  'passwd',
  'pwd',
  'passcode',
  'token',
  'secret',
  'segredo',
  'api key',
  'api_key',
  'api-key',
  'apikey',
  'chave',
  'credencia',
  'credential',
  'contraseña',
  'contrasena',
  'mot de passe',
  'passwort',
  'kennwort',
]
const IS_WORDS = new Set(['é', 'is', 'es', 'est', 'ist'])

/** A step that names a credential and seems to carry it, in prose the redaction patterns do not know. */
function carriesCredential(text: string): boolean {
  const lower = text.toLowerCase()
  const found = CREDENTIAL_CUES.map((cue) => ({ cue, at: lower.indexOf(cue) })).filter(
    ({ at }) => at >= 0,
  )

  if (found.length === 0) return false
  const [{ cue, at }] = found.toSorted((a, b) => a.at - b.at)
  const after = lower.slice(at + cue.length)
  const words = after.split(' ').filter(Boolean)

  return (
    /[:=]\s*\S/.test(after) ||
    (IS_WORDS.has(words[0] ?? '') && words.length > 1) ||
    words.some((word) => /[\d_@#$%^&*+/\\]/.test(word))
  )
}

function planText(value: unknown): string {
  if (typeof value !== 'string') return ''
  const text = redactText(stripInvisibleChars(value))
    .replace(/[\p{Cc}\u2028\u2029]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  if (carriesCredential(text)) return HIDDEN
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

function planEntry(value: unknown): PlanItem | null | 'blank' {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const entry = value as Record<string, unknown>
  const status = planStatus(entry)

  if (!status) return null
  const text = planText(entry.content ?? entry.step ?? entry.text)

  return text ? { text, status } : 'blank'
}

/**
 * The checklist a runtime's list tool carries, in the shape it was written
 * (`todos` for a to-do write, `plan` for a plan update, `items` for a to-do
 * list). Null when the input is not a list or holds anything it cannot read as
 * one: a step with no status or an unknown status is never guessed. An empty
 * list is a valid, cleared checklist.
 */
export function normalizePlan(input: unknown): PlanItem[] | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const record = input as Record<string, unknown>
  const list = [record.todos, record.plan, record.items].find(Array.isArray)

  if (!list) return null
  const items: PlanItem[] = []

  for (const value of list) {
    const entry = planEntry(value)

    if (entry === null) return null
    if (entry !== 'blank' && items.length < PLAN_ITEM_LIMIT) items.push(entry)
  }

  return items
}

export type PlanProgress = {
  /** Steps that count: the ones dropped do not. */
  total: number
  done: number
  /** 1-based position of the step being worked on, among the counted steps; null with nothing left. */
  step: number | null
  current: string | null
  next: string | null
  finished: boolean
}

export function planProgress(items: readonly PlanItem[]): PlanProgress {
  const counted = items.filter((item) => item.status !== 'dropped')
  const done = counted.filter((item) => item.status === 'completed').length
  const index = counted.findIndex((item) => item.status === 'in_progress')
  const at = index >= 0 ? index : counted.findIndex((item) => item.status === 'pending')
  const next = at >= 0 ? counted.slice(at + 1).find((item) => item.status === 'pending') : undefined

  return {
    total: counted.length,
    done,
    step: at >= 0 ? at + 1 : null,
    current: at >= 0 ? counted[at].text : null,
    next: next?.text ?? null,
    finished: counted.length > 0 && done === counted.length,
  }
}
