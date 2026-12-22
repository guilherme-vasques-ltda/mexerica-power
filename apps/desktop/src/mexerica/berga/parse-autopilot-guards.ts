// The late mark, the unread pause and the schedule events; an older server sends none of them.
import { list, text } from './parse-raw.ts'
import {
  AUTOPILOT_SCHEDULE_EVENTS,
  AUTOPILOT_UNREAD_DAYS,
  AUTOPILOT_UNREAD_LIMITS,
} from './types.ts'

import type { Raw } from './parse-raw.ts'
import type { AutopilotScheduleEvent, AutopilotSettings } from './types.ts'

const count = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined

export function parseGuardSettings(
  raw: Raw,
): Pick<
  AutopilotSettings,
  | 'unreadPauseLimit'
  | 'unreadPauseDays'
  | 'pausedReason'
  | 'pausedAt'
  | 'pausedUnread'
  | 'lastScanDueAt'
> {
  const unreadPauseLimit = AUTOPILOT_UNREAD_LIMITS.find((entry) => entry === raw.unreadPauseLimit)
  const unreadPauseDays = AUTOPILOT_UNREAD_DAYS.find((entry) => entry === raw.unreadPauseDays)
  const pausedAt = text(raw.pausedAt)
  const pausedUnread = count(raw.pausedUnread)
  const lastScanDueAt = text(raw.lastScanDueAt)

  return {
    ...(unreadPauseLimit === undefined ? {} : { unreadPauseLimit }),
    ...(unreadPauseDays ? { unreadPauseDays } : {}),
    ...(raw.paused === true && raw.pausedReason === 'unread_notices'
      ? {
          pausedReason: raw.pausedReason,
          ...(pausedAt ? { pausedAt } : {}),
          ...(pausedUnread ? { pausedUnread } : {}),
        }
      : {}),
    ...(lastScanDueAt ? { lastScanDueAt } : {}),
  }
}

function parseScheduleEvent(raw: Raw): AutopilotScheduleEvent[] {
  const id = text(raw.id)
  const event = AUTOPILOT_SCHEDULE_EVENTS.find((entry) => entry === raw.event)
  const dueAt = text(raw.dueAt)
  const unread = count(raw.unread)

  if (!id || !event) return []

  return [
    {
      id,
      event,
      ...(dueAt ? { dueAt } : {}),
      ...(unread ? { unread } : {}),
      createdAt: text(raw.createdAt) ?? '',
    },
  ]
}

export const parseScheduleEvents = (raw: unknown): AutopilotScheduleEvent[] =>
  list(raw).flatMap(parseScheduleEvent)
