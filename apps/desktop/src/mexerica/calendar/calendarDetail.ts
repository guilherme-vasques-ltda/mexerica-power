import { isAutomationEvent, isGoogleEvent } from './calendarData.ts'
import { saveKey } from './savingState.ts'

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
  // A change moved on while its card was open: the card stays on the same event.
  if (isGoogleEvent(opened) && opened.google.save) {
    const key = saveKey(opened.google)

    return [...events.values()]
      .flat()
      .find((row) => isGoogleEvent(row) && saveKey(row.google) === key)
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
