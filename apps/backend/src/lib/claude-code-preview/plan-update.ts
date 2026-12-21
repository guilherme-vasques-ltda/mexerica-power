// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { redactReportText } from '@/mexerica/redaction'

export type PlanEntryStatus = 'pending' | 'in_progress' | 'completed'

export type PlanEntry = { content: string; status: PlanEntryStatus }

export const PLAN_ENTRY_LIMIT = 50
export const PLAN_ENTRY_TEXT_LIMIT = 200

const PLAN_READ_LIMIT = 2000

function fromSubAgent(payload: Record<string, unknown>): boolean {
  const meta = payload._meta as
    { claudeCode?: { parentToolUseId?: unknown; subagent?: unknown } } | undefined

  return Boolean(meta?.claudeCode?.parentToolUseId) || meta?.claudeCode?.subagent === true
}

/** One step's text on a single line, with secrets hidden before it is cut to size. */
function stepText(content: string): string {
  const line = content.slice(0, PLAN_READ_LIMIT).replace(/\s+/g, ' ').trim()

  return Array.from(redactReportText(line)).slice(0, PLAN_ENTRY_TEXT_LIMIT).join('')
}

const PLAN_STATUSES = new Set<string>(['pending', 'in_progress', 'completed'])

/**
 * An ACP `plan` update as the checklist it carries. Null when the update is not
 * a readable list (a step with no known status is never guessed) or belongs to a
 * sub-agent, whose own steps are not the agent's checklist. An empty list is a
 * cleared checklist.
 */
export function parsePlanUpdate(
  payload: Record<string, unknown>,
): { kind: 'agent'; update: { kind: 'plan'; entries: PlanEntry[] } } | null {
  if (!Array.isArray(payload.entries) || fromSubAgent(payload)) return null
  const entries: PlanEntry[] = []

  for (const value of payload.entries) {
    if (!value || typeof value !== 'object') return null
    const { content, status } = value as Record<string, unknown>

    if (typeof content !== 'string' || typeof status !== 'string' || !PLAN_STATUSES.has(status))
      return null
    if (entries.length >= PLAN_ENTRY_LIMIT) continue
    const text = stepText(content)

    if (text) entries.push({ content: text, status: status as PlanEntryStatus })
  }

  return { kind: 'agent', update: { kind: 'plan', entries } }
}
