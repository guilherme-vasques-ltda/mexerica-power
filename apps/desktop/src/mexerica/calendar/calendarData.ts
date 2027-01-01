// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { queryOptions } from '@tanstack/react-query'

import { api } from '../../api.ts'
import { locale, t } from '../../i18n/index.ts'
import { queryKeys } from '../../lib/query/keys.ts'
import { formatEventTime } from '../../views/triggers/calendar/model.ts'
import { buildScheduleEvents } from '../../views/triggers/calendar/occurrences.ts'
import { triggerAnomalyLabel } from '../trigger-editor/anomalyLabel.ts'

import { ottoTitle } from './calendarOtto.ts'
import { saveLabel } from './saveLabel.ts'

import type { CalendarSource } from './calendarSources.ts'
import type { AgentTrigger, AgentTriggerRunAnomaly } from '../../api/agent-trigger-types.ts'
import type { GoogleOccurrence } from './calendarGoogle.ts'
import type { LoopOccurrence } from './calendarLoops.ts'
import type { OttoOccurrence } from './calendarOtto.ts'
import type { ReminderOccurrence, TaskOccurrence } from './calendarPersonal.ts'

export const dayFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'full' })

export const calendarQuery = (
  teamId: string,
  userId: string,
  read: (teamId: string) => Promise<AgentTrigger[]> = api.agentListTriggers,
) =>
  queryOptions({
    queryKey: queryKeys.triggerList(teamId, 'automation-calendar', userId),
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
  anomaly?: Pick<AgentTriggerRunAnomaly, 'kind' | 'reason' | 'readsDrop'>
}

/**
 * Anything the grid places: an automation's run, a loop's next check (with Loops on), one of the
 * person's one-time reminders or the due date of one of their personal tasks.
 */
export type CalendarEvent =
  | CalendarOccurrence
  | LoopOccurrence
  | ReminderOccurrence
  | TaskOccurrence
  | GoogleOccurrence
  | OttoOccurrence

export const isAutomationEvent = (row: CalendarEvent): row is CalendarOccurrence => 'trigger' in row
export const isLoopEvent = (row: CalendarEvent): row is LoopOccurrence => 'loop' in row
export const isReminderEvent = (row: CalendarEvent): row is ReminderOccurrence => 'reminder' in row
export const isTaskEvent = (row: CalendarEvent): row is TaskOccurrence => 'task' in row
export const isGoogleEvent = (row: CalendarEvent): row is GoogleOccurrence => 'google' in row
export const isOttoEvent = (row: CalendarEvent): row is OttoOccurrence => 'otto' in row
export const isAllDay = (row: CalendarEvent) =>
  (isTaskEvent(row) || isGoogleEvent(row)) && row.allDay

export function eventName(row: CalendarEvent): string {
  if (isAutomationEvent(row)) return row.trigger.name
  if (isLoopEvent(row)) return row.loop.reason
  if (isReminderEvent(row)) return row.reminder.text
  if (isGoogleEvent(row))
    return row.google.title || (row.google.busyOnly ? t('Busy|calendar') : t('Untitled'))
  if (isOttoEvent(row)) return ottoTitle(row.otto)

  return row.task.title
}

/** Where the event lands: the automation's destination or the loop's or reminder's conversation. */
export function eventSessionId(row: CalendarEvent): string | undefined {
  if (isAutomationEvent(row)) return row.trigger.targetSessionId
  if (isLoopEvent(row)) return row.loop.sessionId
  if (isReminderEvent(row)) return row.reminder.sessionId

  return undefined
}

/** The time a chip shows: the hour, or "All day" for a task due on a day. */
export const eventTime = (row: CalendarEvent) =>
  isAllDay(row) ? t('All day') : formatEventTime(row.start)

/** Merges a day's events in time order, then by name. */
export const byStart = (a: CalendarEvent, b: CalendarEvent) =>
  a.start.getTime() - b.start.getTime() || eventName(a).localeCompare(eventName(b))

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
  const history = trigger.runAnomalies ?? []
  // A history entry keeps its own id across refreshes.
  const entries: Recorded[] = history.map((entry) => ({
    key: `${trigger.id}:anomaly:${entry.id}`,
    status: 'missed',
    at: entry.at,
    anomaly: {
      kind: entry.kind,
      ...(entry.reason ? { reason: entry.reason } : {}),
      ...(entry.readsDrop ? { readsDrop: entry.readsDrop } : {}),
    },
  }))

  if (trigger.triggerType === 'webhook')
    return trigger.lastRunAt ? [...entries, signal(trigger, 'webhook', trigger.lastRunAt)] : entries

  // Only a scheduled fire sets `lastFiredAt`; one by place keeps its latest run in `lastRunAt`.
  const started = trigger.triggerType === 'place' ? trigger.lastRunAt : trigger.lastFiredAt

  if (started) entries.push(signal(trigger, 'started', started))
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

  return rows.sort(byStart)
}

export const statusLabels: Record<Status, string> = {
  scheduled: t('Scheduled'),
  paused: t('Paused'),
  started: t('Started'),
  missed: t('Missed run'),
  webhook: t('Webhook'),
}

/** Why a missed run went wrong, as far as the server knows; undefined for other statuses. */
export function anomalyReasonLabel(row: CalendarEvent): string | undefined {
  if (!isAutomationEvent(row) || row.status !== 'missed') return undefined

  return triggerAnomalyLabel(row.anomaly?.reason, row.anomaly?.readsDrop)
}

export const isRecord = (row: CalendarEvent) =>
  row.status !== 'scheduled' && row.status !== 'paused'

/** "Loop check 2 of 10": the check this event is, counting the ones already made. */
export const loopCheckLabel = (row: LoopOccurrence) =>
  t('Loop check {count} of {max}', { count: row.loop.checks + 1, max: row.loop.maxChecks })

/** What the event is: an automation's status, the loop's check, a reminder or a task. */
export function eventKindLabel(row: CalendarEvent): string {
  if (isAutomationEvent(row)) return statusLabels[row.status]
  if (isLoopEvent(row)) return loopCheckLabel(row)
  if (isReminderEvent(row)) return t('Reminder')
  if (isGoogleEvent(row)) return row.google.calendarName
  if (isOttoEvent(row)) return t('Scheduled post')
  if (row.block) return row.status === 'done' ? t('Done') : t('Reserved time')

  return t('My tasks')
}

export function occurrenceLabel(row: CalendarEvent, bot?: string) {
  return [
    dayFormat.format(row.start),
    eventTime(row),
    eventName(row),
    bot,
    eventKindLabel(row),
    isGoogleEvent(row) && row.google.save && saveLabel(row.google.save),
    isAutomationEvent(row) && row.anomaly?.kind === 'manual' && t('Manual run'),
    anomalyReasonLabel(row),
  ]
    .filter(Boolean)
    .join(' · ')
}

export function dayLabel(date: Date, count: number) {
  const day = dayFormat.format(date)

  return count ? `${day} · ${t('Occurrences: {count}', { count })}` : day
}

export function sourceName(source: CalendarSource) {
  if (source.kind === 'other') return t('Unknown destination')
  if (source.kind === 'personal') return t('My tasks')

  return source.name || t('Untitled')
}
