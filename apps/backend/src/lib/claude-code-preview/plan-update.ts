// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { CREDENTIAL_HIDDEN, carriesCredential, redactReportText } from '@/mexerica/redaction'

export type PlanEntryStatus =
  | 'pending'
  | 'in_progress'
  | 'completed'
  | 'cancelled'
  | 'canceled'
  | 'skipped'
  | 'dropped'
  | 'deleted'

export type PlanEntry = { content: string; status: PlanEntryStatus }

export type PlanReport = { entries: PlanEntry[]; partial?: boolean }

export const PLAN_ENTRY_LIMIT = 200
const LEGACY_PLAN_LIMIT = 50

/** A stored list at the old limit could have lost steps before it was written. */
export function reportedPlanPartial(partial: unknown, length: number): boolean | undefined {
  if (partial === true || partial === false) return partial

  return length === LEGACY_PLAN_LIMIT ? true : undefined
}
export const PLAN_ENTRY_TEXT_LIMIT = 200

const PLAN_READ_LIMIT = 2000

function fromSubAgent(payload: Record<string, unknown>): boolean {
  const meta = payload._meta as
    { claudeCode?: { parentToolUseId?: unknown; subagent?: unknown } } | undefined

  return Boolean(meta?.claudeCode?.parentToolUseId) || meta?.claudeCode?.subagent === true
}

/**
 * One step's text on a single line. Nothing is cut before the scanner has read all of
 * it, or a secret split by the cut would leave its raw start behind: a step longer than
 * the safe reading size is hidden whole, and an accepted one is cleaned whole and only
 * then cut for display.
 */
function stepText(content: string): string {
  if (content.length > PLAN_READ_LIMIT) return CREDENTIAL_HIDDEN
  const clean = redactReportText(content).replace(/\s+/g, ' ').trim()

  if (!clean) return ''
  if (carriesCredential(clean)) return CREDENTIAL_HIDDEN

  return Array.from(clean).slice(0, PLAN_ENTRY_TEXT_LIMIT).join('')
}

// ACP names three; a runtime's task list can also end a step without finishing it. The desktop
// reads the same words, so they pass as written.
const PLAN_STATUSES = new Set<string>([
  'pending',
  'in_progress',
  'completed',
  'cancelled',
  'canceled',
  'skipped',
  'dropped',
  'deleted',
])

/**
 * An ACP `plan` update as the checklist it carries. Null when the update is not
 * a readable list (a step with no known status is never guessed) or belongs to a
 * sub-agent, whose own steps are not the agent's checklist. An empty list is a
 * cleared checklist.
 */
export function parsePlanUpdate(
  payload: Record<string, unknown>,
): { kind: 'agent'; update: { kind: 'plan' } & PlanReport } | null {
  if (!Array.isArray(payload.entries) || fromSubAgent(payload)) return null
  const entries: PlanEntry[] = []

  for (const value of payload.entries.slice(0, PLAN_ENTRY_LIMIT)) {
    if (!value || typeof value !== 'object') return null
    const { content, status } = value as Record<string, unknown>

    if (typeof content !== 'string' || typeof status !== 'string' || !PLAN_STATUSES.has(status))
      return null
    const text = stepText(content)

    if (text) entries.push({ content: text, status: status as PlanEntryStatus })
  }

  const partial = payload.entries.length > PLAN_ENTRY_LIMIT

  return {
    kind: 'agent',
    update: {
      kind: 'plan',
      entries,
      ...(partial || entries.length === LEGACY_PLAN_LIMIT ? { partial } : {}),
    },
  }
}
