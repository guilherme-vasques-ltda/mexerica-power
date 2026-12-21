// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export type PlanEntryStatus = 'pending' | 'in_progress' | 'completed'

export type PlanEntry = { content: string; status: PlanEntryStatus }

export const PLAN_ENTRY_LIMIT = 50
export const PLAN_ENTRY_TEXT_LIMIT = 200

function fromSubAgent(payload: Record<string, unknown>): boolean {
  const meta = payload._meta as { claudeCode?: { parentToolUseId?: unknown } } | undefined

  return Boolean(meta?.claudeCode?.parentToolUseId)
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
    const text = Array.from(content.replace(/\s+/g, ' ').trim())

    if (text.length > 0 && entries.length < PLAN_ENTRY_LIMIT)
      entries.push({
        content: text.slice(0, PLAN_ENTRY_TEXT_LIMIT).join(''),
        status: status as PlanEntryStatus,
      })
  }

  return { kind: 'agent', update: { kind: 'plan', entries } }
}
