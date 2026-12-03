import { queryOptions } from '@tanstack/react-query'

import { api } from '../../api.ts'
import { locale } from '../../i18n/index.ts'
import { queryKeys } from '../../lib/query/keys.ts'
import { buildScheduleEvents } from '../../views/triggers/calendar/occurrences.ts'

import type { AgentTrigger } from '../../api/agent-trigger-types.ts'

export const dayFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'full' })

export const calendarQuery = (
  teamId: string,
  userId: string,
  read: (teamId: string) => Promise<AgentTrigger[]> = api.agentListTriggers,
) =>
  queryOptions({
    queryKey: [...queryKeys.team(teamId), 'automation-calendar', userId],
    enabled: Boolean(teamId && userId),
    queryFn: async () =>
      (await read(teamId)).filter(
        (trigger) => trigger.teamId === teamId && trigger.userId === userId,
      ),
    refetchInterval: 60_000,
  })

type Status = 'scheduled' | 'paused' | 'started' | 'missed' | 'webhook'

export type CalendarOccurrence = {
  key: string
  trigger: AgentTrigger
  start: Date
  status: Status
}

export function calendarOccurrences(
  triggers: AgentTrigger[],
  start: Date,
  end: Date,
  now: Date,
): CalendarOccurrence[] {
  const rows: CalendarOccurrence[] = []
  const projectionStart = now > start ? now : start

  for (const trigger of triggers) {
    const expiry = trigger.expiresAt ? new Date(trigger.expiresAt) : end
    const projectionEnd = expiry < end ? expiry : end

    if (projectionStart < projectionEnd) {
      for (const event of buildScheduleEvents([trigger], projectionStart, projectionEnd)) {
        rows.push({
          key: event.key,
          trigger,
          start: event.start,
          status: event.enabled ? 'scheduled' : 'paused',
        })
      }
    }
    const recorded: [Status, string | undefined][] =
      trigger.triggerType === 'webhook'
        ? [['webhook', trigger.lastRunAt]]
        : [
            ['started', trigger.lastFiredAt],
            ['missed', trigger.missedRunAt],
          ]

    for (const [status, value] of recorded) {
      if (!value) continue
      const instant = new Date(value)

      if (instant >= start && instant < end && instant <= now) {
        rows.push({
          key: `${trigger.id}:${status}@${String(instant.getTime())}`,
          trigger,
          start: instant,
          status,
        })
      }
    }
  }

  return rows.sort(
    (a, b) => a.start.getTime() - b.start.getTime() || a.trigger.name.localeCompare(b.trigger.name),
  )
}
