// What the calendar turns into a new scheduled automation (MEP-1784): the empty time the person
// picked, how often it repeats, and what the short form sends.
import { buildCron } from '../../views/triggers/cron.ts'
import { previewRuns } from '../trigger-editor/editorState.ts'

import type { CreateAgentTriggerInput } from '../../api/agent-trigger-types.ts'

/** Kept as the clock reads, so a day the clocks change does not move the time picked. */
export type CalendarSlot = { day: Date; hour: number; minute: number }

export type SlotRepeat = 'week' | 'weekdays' | 'day'

const DAYS: Record<SlotRepeat, (day: Date) => number[]> = {
  week: (day) => [day.getDay()],
  weekdays: () => [1, 2, 3, 4, 5],
  day: () => [0, 1, 2, 3, 4, 5, 6],
}

export const slotCron = ({ day, hour, minute }: CalendarSlot, repeat: SlotRepeat) =>
  buildCron({ kind: 'at-time', hour, minute, days: DAYS[repeat](day) })

export const slotStart = ({ day, hour, minute }: CalendarSlot) =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute)

export type NewAutomationDraft = {
  name: string
  instructions: string
  sessionId: string
  expression: string
  zone: string
}

export type NewAutomationProblem = 'name' | 'instructions' | 'conversation' | 'schedule'

export function newAutomationInput(
  draft: NewAutomationDraft,
  now: Date,
):
  | { input: Omit<CreateAgentTriggerInput, 'dedupeKey'>; problem?: never }
  | { input?: never; problem: NewAutomationProblem } {
  const name = draft.name.trim()
  const messageTemplate = draft.instructions.trim()
  const cronExpression = draft.expression.trim()

  if (!name || name.length > 100) return { problem: 'name' }
  if (!messageTemplate) return { problem: 'instructions' }
  if (!draft.sessionId) return { problem: 'conversation' }
  if (!previewRuns(cronExpression, draft.zone, now).length) return { problem: 'schedule' }

  return {
    input: {
      triggerType: 'cron',
      name,
      messageTemplate,
      targetSessionId: draft.sessionId,
      cronExpression,
      timeZone: draft.zone,
    },
  }
}

/**
 * One key per content: sending the same form again, as after a lost answer, finds the automation
 * already made, while a form changed since then is a new one.
 */
export function dedupeKeys(create: () => string = () => crypto.randomUUID()) {
  let last: { content: string; key: string } | undefined

  return (input: Omit<CreateAgentTriggerInput, 'dedupeKey'>): string => {
    const content = JSON.stringify(input)

    if (last?.content !== content) last = { content, key: `calendar:${create()}` }

    return last.key
  }
}
