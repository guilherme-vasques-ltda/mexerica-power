import { queryOptions } from '@tanstack/react-query'

import { api } from '../../api.ts'
import { locale, t } from '../../i18n/index.ts'
import { queryKeys } from '../../lib/query/keys.ts'
import { formatEventTime } from '../../views/triggers/calendar/model.ts'
import { buildScheduleEvents } from '../../views/triggers/calendar/occurrences.ts'

import type { AgentTrigger, AgentTriggerRunAnomaly } from '../../api/agent-trigger-types.ts'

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
  /** The key its colour comes from: its Bot or channel, so the filters show the same colour. */
  color: string
  /** MEP-781: on a missed run from the server's history; absent on a bare `missedRunAt`. */
  anomaly?: Pick<AgentTriggerRunAnomaly, 'kind' | 'reason'>
}

type Recorded = Pick<CalendarOccurrence, 'key' | 'status' | 'anomaly'> & { at: string }

/** A signal is keyed by its instant, so a refresh of the same one keeps its row. */
const signal = (trigger: AgentTrigger, status: Status, at: string): Recorded => ({
  key: `${trigger.id}:${status}@${String(new Date(at).getTime())}`,
  status,
  at,
})

/**
 * The past entries a Trigger recorded: its latest fire, each run that went wrong (MEP-781), and
 * `missedRunAt` only when the history does not already place it, as on an older server or row.
 */
function recordedEntries(trigger: AgentTrigger): Recorded[] {
  if (trigger.triggerType === 'webhook')
    return trigger.lastRunAt ? [signal(trigger, 'webhook', trigger.lastRunAt)] : []
  const history = trigger.runAnomalies ?? []
  // A history entry keeps its own id across refreshes.
  const entries: Recorded[] = history.map((entry) => ({
    key: `${trigger.id}:anomaly:${entry.id}`,
    status: 'missed',
    at: entry.at,
    anomaly: { kind: entry.kind, ...(entry.reason ? { reason: entry.reason } : {}) },
  }))

  if (trigger.lastFiredAt) entries.push(signal(trigger, 'started', trigger.lastFiredAt))
  const { missedRunAt } = trigger
  const placed = (value?: string) =>
    value !== undefined &&
    missedRunAt !== undefined &&
    Date.parse(value) === Date.parse(missedRunAt)

  if (missedRunAt && !history.some((entry) => placed(entry.at) || placed(entry.firedAt)))
    entries.push(signal(trigger, 'missed', missedRunAt))

  return entries
}

export function calendarOccurrences(
  triggers: AgentTrigger[],
  start: Date,
  end: Date,
  now: Date,
  colorOf: (trigger: AgentTrigger) => string = (trigger) => trigger.id,
): CalendarOccurrence[] {
  const rows: CalendarOccurrence[] = []
  const projectionStart = now > start ? now : start

  for (const trigger of triggers) {
    const color = colorOf(trigger)
    const expiry = trigger.expiresAt ? new Date(trigger.expiresAt) : end
    const projectionEnd = expiry < end ? expiry : end

    if (projectionStart < projectionEnd) {
      for (const event of buildScheduleEvents([trigger], projectionStart, projectionEnd)) {
        rows.push({
          key: event.key,
          trigger,
          start: event.start,
          status: event.enabled ? 'scheduled' : 'paused',
          color,
        })
      }
    }
    for (const { at, ...entry } of recordedEntries(trigger)) {
      const instant = new Date(at)

      if (instant >= start && instant < end && instant <= now)
        rows.push({ ...entry, trigger, start: instant, color })
    }
  }

  return rows.sort(
    (a, b) => a.start.getTime() - b.start.getTime() || a.trigger.name.localeCompare(b.trigger.name),
  )
}

export const statusLabels: Record<Status, string> = {
  scheduled: t('Scheduled'),
  paused: t('Paused'),
  started: t('Started'),
  missed: t('Missed run'),
  webhook: t('Webhook'),
}

/** Why a missed run went wrong, as far as the server knows; undefined for other statuses. */
export function anomalyReasonLabel(row: CalendarOccurrence): string | undefined {
  if (row.status !== 'missed') return undefined
  if (row.anomaly?.reason === 'did-not-run') return t('Did not start')
  if (row.anomaly?.reason === 'cut-off-after-tools')
    return t('Stopped after using tools. Check what it did before running it again.')

  return t('Reason not recorded')
}

export const isRecord = (row: CalendarOccurrence) =>
  row.status !== 'scheduled' && row.status !== 'paused'

export function occurrenceLabel(row: CalendarOccurrence, bot?: string) {
  return [
    dayFormat.format(row.start),
    formatEventTime(row.start),
    row.trigger.name,
    bot,
    statusLabels[row.status],
    row.anomaly?.kind === 'manual' && t('Manual run'),
    anomalyReasonLabel(row),
  ]
    .filter(Boolean)
    .join(' · ')
}

export function dayLabel(date: Date, count: number) {
  const day = dayFormat.format(date)

  return count ? `${day} · ${t('Occurrences: {count}', { count })}` : day
}
