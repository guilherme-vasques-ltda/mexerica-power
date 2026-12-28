import { isAutomationEvent } from './calendarData.ts'

import type { AgentTrigger } from '../../api/agent-trigger-types.ts'
import type { CalendarEvent } from './calendarData.ts'

export function calendarDetail(
  events: ReadonlyMap<string, CalendarEvent[]>,
  triggers: AgentTrigger[],
  opened: CalendarEvent | undefined,
  now: Date,
): CalendarEvent | undefined {
  if (!opened) return undefined
  for (const day of events.values()) {
    const listed = day.find((row) => row.key === opened.key)

    if (listed) return listed
  }
  if (!isAutomationEvent(opened) || opened.status !== 'scheduled' || opened.start > now)
    return undefined
  const trigger = triggers.find(({ id }) => id === opened.trigger.id)

  if (
    !trigger?.enabled ||
    trigger.triggerType !== opened.trigger.triggerType ||
    trigger.cronExpression !== opened.trigger.cronExpression ||
    trigger.timeZone !== opened.trigger.timeZone ||
    trigger.expiresAt !== opened.trigger.expiresAt ||
    (trigger.expiresAt && Date.parse(trigger.expiresAt) <= now.getTime())
  )
    return undefined

  return { ...opened, trigger }
}
