// Two guards on a member's automatic checks: a round that ran long after its time is one round
// marked late, and checks pause when their notices pile up unread. Pure rules, no database.
import { z } from 'zod'

import { MINUTE } from './brief-policy'

import type { AutopilotReviewFields } from './autopilot-review-policy'

/** Unread notices that pause the checks; 0 never pauses. */
export const UNREAD_PAUSE_LIMITS = [0, 3, 5, 10, 20] as const
export type UnreadPauseLimit = (typeof UNREAD_PAUSE_LIMITS)[number]
export const DEFAULT_UNREAD_PAUSE_LIMIT: UnreadPauseLimit = 5

/** Days a notice waits unread before it counts. Three days outlast a weekend away. */
export const UNREAD_PAUSE_DAYS = [1, 3, 7] as const
export type UnreadPauseDays = (typeof UNREAD_PAUSE_DAYS)[number]
export const DEFAULT_UNREAD_PAUSE_DAYS: UnreadPauseDays = 3

export type AutopilotPausedReason = 'unread_notices'

export type AutopilotGuardFields = AutopilotReviewFields & {
  unreadPauseLimit?: UnreadPauseLimit
  unreadPauseDays?: UnreadPauseDays
  /** Analysis time of the newest notice the member has already been shown. */
  noticesReadThrough?: Date
  /** Set only when the server paused the checks; a member's own pause has no reason. */
  pausedReason?: AutopilotPausedReason
  pausedAt?: Date
  pausedUnread?: number
  /** When the round being claimed was first due, kept while nothing could run it. */
  scanDueAt?: Date
  /** When the last round was due; present only if that round ran late. */
  lastScanDueAt?: Date
}

export type AutopilotGuardView = {
  unreadPauseLimit: UnreadPauseLimit
  unreadPauseDays: UnreadPauseDays
  pausedReason?: AutopilotPausedReason
  pausedAt?: string
  pausedUnread?: number
  lastScanDueAt?: string
}

/** One of the numbers a setting offers. */
export const oneOf = <T extends number>(options: readonly T[]) =>
  z.custom<T>((value) => options.some((option) => option === value))

export const guardPatchShape = {
  unreadPauseLimit: oneOf(UNREAD_PAUSE_LIMITS).optional(),
  unreadPauseDays: oneOf(UNREAD_PAUSE_DAYS).optional(),
}

type GuardPatch = { unreadPauseLimit?: UnreadPauseLimit; unreadPauseDays?: UnreadPauseDays }

export const guardLimits = (doc: AutopilotGuardFields | null | undefined) => ({
  unreadPauseLimit: doc?.unreadPauseLimit ?? DEFAULT_UNREAD_PAUSE_LIMIT,
  unreadPauseDays: doc?.unreadPauseDays ?? DEFAULT_UNREAD_PAUSE_DAYS,
})

export const patchedGuardLimits = (current: AutopilotGuardFields | null, patch: GuardPatch) =>
  guardLimits({
    unreadPauseLimit: patch.unreadPauseLimit ?? current?.unreadPauseLimit,
    unreadPauseDays: patch.unreadPauseDays ?? current?.unreadPauseDays,
  })

export function guardView(
  doc: (AutopilotGuardFields & { paused: boolean }) | null,
): AutopilotGuardView {
  return {
    ...guardLimits(doc),
    ...(doc?.paused && doc.pausedReason
      ? {
          pausedReason: doc.pausedReason,
          ...(doc.pausedAt ? { pausedAt: doc.pausedAt.toISOString() } : {}),
          ...(doc.pausedUnread === undefined ? {} : { pausedUnread: doc.pausedUnread }),
        }
      : {}),
    ...(doc?.lastScanDueAt ? { lastScanDueAt: doc.lastScanDueAt.toISOString() } : {}),
  }
}

/** A round is late once at least one whole interval of the member's own schedule went by. */
export function lateDueAt(
  account: AutopilotGuardFields & { intervalMinutes: number },
  startedAt: Date,
): Date | undefined {
  const { scanDueAt, intervalMinutes } = account

  return scanDueAt && startedAt.getTime() - scanDueAt.getTime() >= intervalMinutes * MINUTE
    ? scanDueAt
    : undefined
}

export const PAUSE_REASON_UNSET = { pausedReason: '', pausedAt: '', pausedUnread: '' } as const

/** Resuming is the member's answer to the notices, so the count starts again from there. */
export function resumeGuards(
  current: AutopilotGuardFields & { paused: boolean },
  paused: boolean,
  now: Date,
): { set: Partial<AutopilotGuardFields>; unset: Record<string, ''> } {
  if (paused || !current.paused) return { set: {}, unset: {} }

  return { set: { noticesReadThrough: now }, unset: PAUSE_REASON_UNSET }
}
