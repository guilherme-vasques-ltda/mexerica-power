// What happened to the schedule itself: a late round, a pause by the server, a member resuming.
// Kept in the Autopilot audit log beside the replies, and read apart from them.
import { randomUUID } from 'node:crypto'

import { db } from '@/lib/db'
import { logError } from '@/lib/observability'

import { AUDIT_RETENTION_MS } from './autopilot-audit'
import { normalizeAutopilotScope } from './autopilot-settings-policy'

import type { Scope } from './proposal-store'

export type AutopilotScheduleEventKind =
  'late_round' | 'paused_unread' | 'resumed' | 'review_kept' | 'review_paused'

type ScheduleEventDoc = Scope & {
  _id: string
  event: AutopilotScheduleEventKind
  /** When the late round was due. */
  dueAt?: Date
  /** How many unread notices paused the checks. */
  unread?: number
  createdAt: Date
  purgeAt: Date
}

export type AutopilotScheduleEventView = {
  id: string
  event: AutopilotScheduleEventKind
  dueAt?: string
  unread?: number
  createdAt: string
}

const MAX_EVENTS_LISTED = 20

const scheduleEvents = () => db().collection<ScheduleEventDoc>('mexerica_berga_autopilot_audit')

/** Best effort: the schedule's own state already holds the outcome if this write is lost. */
export async function recordScheduleEvent(
  scope: Scope,
  entry: Pick<ScheduleEventDoc, 'event' | 'dueAt' | 'unread'>,
  now: Date,
): Promise<void> {
  try {
    await scheduleEvents().insertOne({
      _id: randomUUID(),
      ...normalizeAutopilotScope(scope),
      ...entry,
      createdAt: now,
      purgeAt: new Date(now.getTime() + AUDIT_RETENTION_MS),
    })
  } catch (error) {
    logError('mexerica.berga.autopilot_schedule_event_failed', error, { team_id: scope.teamId })
  }
}

export async function listScheduleEvents(
  scope: Scope,
  now = new Date(),
): Promise<AutopilotScheduleEventView[]> {
  const rows = await scheduleEvents()
    .find({ ...normalizeAutopilotScope(scope), event: { $exists: true }, purgeAt: { $gt: now } })
    .sort({ createdAt: -1 })
    .limit(MAX_EVENTS_LISTED)
    .toArray()

  return rows.map(({ _id, event, dueAt, unread, createdAt }) => ({
    id: _id,
    event,
    ...(dueAt ? { dueAt: dueAt.toISOString() } : {}),
    ...(unread === undefined ? {} : { unread }),
    createdAt: createdAt.toISOString(),
  }))
}
