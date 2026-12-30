import { nextOccurrencesAfter } from '../../views/triggers/calendar/occurrences.ts'
import { datetimeLocalValue } from '../conversation-lifecycle/snooze.ts'

import type { AgentTrigger, UpdateAgentTriggerInput } from '../../api/agent-trigger-types'

export const MIN_TIMEOUT = 30
export const MAX_TIMEOUT = 1800
export const TIMEOUT_PRESETS = [120, 300, 900, 1800]

export const canEditTimeout = (trigger: AgentTrigger) =>
  trigger.timeoutSeconds !== undefined && trigger.timeoutEditable !== false

export const MAX_STOP_POINTS = 10
export const MAX_STOP_POINT_CHARS = 200

/** A channel automation starts no turn, so it has nowhere to stop. */
export const canEditStopPoints = (trigger: AgentTrigger) =>
  trigger.stopPoints !== undefined && trigger.timeoutEditable !== false

/** Needs a run of its own, too; a server that does not know it sends nothing. */
export const canEditItemJobs = (trigger: AgentTrigger) =>
  trigger.itemJobs !== undefined && trigger.timeoutEditable !== false

/** One point per line, as the server keeps them: no blanks and no repeats. */
export function stopPointLines(text: string): string[] {
  const points = new Map<string, string>()

  for (const line of text.split('\n')) {
    const point = line.replace(/\s+/gu, ' ').trim()

    if (point && !points.has(point.toLowerCase())) points.set(point.toLowerCase(), point)
  }

  return [...points.values()]
}

/** An older server does not say how the automation notifies, so the switch stays out. */
export const canEditNotifyMode = (trigger: AgentTrigger) => trigger.notifyMode !== undefined

export function initialTriggerDraft(trigger: AgentTrigger) {
  const seconds = trigger.timeoutSeconds

  return {
    name: trigger.name,
    instructions: trigger.messageTemplate,
    expression: trigger.cronExpression ?? '',
    zone: trigger.timeZone ?? 'UTC',
    expiry: trigger.expiresAt ? datetimeLocalValue(new Date(trigger.expiresAt)) : '',
    timeout:
      seconds == null ? 'default' : TIMEOUT_PRESETS.includes(seconds) ? String(seconds) : 'custom',
    customSeconds: seconds == null ? '' : String(seconds),
    stopPoints: (trigger.stopPoints ?? []).join('\n'),
    itemJobs: trigger.itemJobs ?? false,
    requireQuote: trigger.requireQuote ?? false,
    reserve: trigger.reserve ?? null,
    newsOnly: trigger.notifyMode === 'news',
  }
}

export type TriggerDraft = ReturnType<typeof initialTriggerDraft>

/** The date field shows minutes, but an unchanged expiry keeps its stored instant. */
export function triggerDraftExpiry(expiry: string, baseline: string, saved?: string) {
  const value = expiry === baseline ? saved : expiry

  return value ? new Date(value) : undefined
}

function upcomingRuns(expression: string, zone: string, now: Date) {
  if (expression.trim().split(/\s+/u).length !== 5) return []
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone })
  } catch {
    return []
  }

  return nextOccurrencesAfter(expression, now, 3, zone)
}

export function previewSchedule(expression: string, zone: string, now: Date, expiry?: Date) {
  const upcoming = upcomingRuns(expression, zone, now)
  const first = upcoming[0]

  return {
    runs: expiry ? upcoming.filter((run) => run < expiry) : upcoming,
    conflict: expiry && expiry > now && first && first >= expiry ? { first, expiry } : undefined,
  }
}

export function previewRuns(expression: string, zone: string, now: Date, expiry?: Date) {
  return previewSchedule(expression, zone, now, expiry).runs
}

type Problem = 'name' | 'instructions' | 'schedule' | 'expiry' | 'timeout' | 'stopPoints'

export function triggerEditPatch(
  trigger: AgentTrigger,
  draft: TriggerDraft,
  now: Date,
): { patch: UpdateAgentTriggerInput; problem?: never } | { patch?: never; problem: Problem } {
  const before = initialTriggerDraft(trigger)
  const name = draft.name.trim()
  const instructions = draft.instructions.trim()
  const expression = draft.expression.trim()

  if (!name || name.length > 100) return { problem: 'name' }
  if (!instructions) return { problem: 'instructions' }
  const patch: UpdateAgentTriggerInput = {}

  if (name !== before.name.trim()) patch.name = name
  if (instructions !== before.instructions.trim()) patch.messageTemplate = instructions
  if (
    trigger.triggerType === 'cron' &&
    (expression !== before.expression.trim() || draft.zone !== before.zone)
  ) {
    if (!previewRuns(expression, draft.zone, now).length) return { problem: 'schedule' }
    patch.cronExpression = expression
    patch.timeZone = draft.zone
  }
  if (draft.expiry !== before.expiry) {
    const expiry = triggerDraftExpiry(draft.expiry, before.expiry, trigger.expiresAt)

    if (expiry && (!Number.isFinite(expiry.getTime()) || expiry.getTime() <= now.getTime()))
      return { problem: 'expiry' }
    patch.expiresAt = expiry?.toISOString() ?? null
  }
  if (canEditTimeout(trigger)) {
    const seconds =
      draft.timeout === 'default'
        ? null
        : Number(draft.timeout === 'custom' ? draft.customSeconds : draft.timeout)

    if (
      seconds !== null &&
      (!Number.isInteger(seconds) || seconds < MIN_TIMEOUT || seconds > MAX_TIMEOUT)
    )
      return { problem: 'timeout' }
    if (seconds !== (trigger.timeoutSeconds ?? null)) patch.timeoutSeconds = seconds
  }
  if (canEditStopPoints(trigger)) {
    const points = stopPointLines(draft.stopPoints)

    if (
      points.length > MAX_STOP_POINTS ||
      points.some((point) => Array.from(point).length > MAX_STOP_POINT_CHARS)
    )
      return { problem: 'stopPoints' }
    if (points.join('\n') !== before.stopPoints) patch.stopPoints = points
  }
  if (canEditItemJobs(trigger) && draft.itemJobs !== before.itemJobs)
    patch.itemJobs = draft.itemJobs
  if (
    canEditItemJobs(trigger) &&
    draft.itemJobs &&
    draft.requireQuote !== before.requireQuote &&
    (trigger.quoteEditable || (before.requireQuote && !draft.requireQuote))
  )
    patch.requireQuote = draft.requireQuote
  if (
    !draft.itemJobs &&
    trigger.reserve !== undefined &&
    (draft.reserve?.hours !== before.reserve?.hours ||
      draft.reserve?.percent !== before.reserve?.percent)
  )
    patch.reserve = draft.reserve
  if (canEditNotifyMode(trigger) && draft.newsOnly !== before.newsOnly)
    patch.notifyMode = draft.newsOnly ? 'news' : 'always'

  return { patch }
}
