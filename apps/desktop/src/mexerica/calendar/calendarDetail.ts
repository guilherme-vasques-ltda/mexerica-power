import { isAutomationEvent } from './calendarData.ts'

import type { AgentTrigger } from '../../api/agent-trigger-types.ts'
import type { CalendarEvent } from './calendarData.ts'

export function calendarDetail(
  events: ReadonlyMap<string, CalendarEvent[]>,
  triggers: AgentTrigger[],
  opened?: CalendarEvent,
): CalendarEvent | undefined {
  if (!opened) return undefined
  for (const day of events.values()) {
    const listed = day.find((row) => row.key === opened.key)

    if (listed) return listed
  }
  if (!isAutomationEvent(opened)) return undefined
  const trigger = triggers.find(({ id }) => id === opened.trigger.id)

  return trigger ? { ...opened, trigger } : undefined
}
