// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { AppError } from '@/lib/errors'

import { normalizeId } from '../composio-departure-marks'

import { inQuietHours, localDay, localMinutes, MINUTE } from './brief-policy'

import type { BriefPreferences } from './brief-policy'
import type { Scope } from './proposal-store'

export const AUTOPILOT_INTERVAL_OPTIONS = [15, 30, 60, 120] as const
export type AutopilotIntervalMinutes = (typeof AUTOPILOT_INTERVAL_OPTIONS)[number]
export const DEFAULT_INTERVAL_MINUTES: AutopilotIntervalMinutes = 30

export const MIN_DAILY_SCAN_LIMIT = 1
export const MAX_DAILY_SCAN_LIMIT = 24
export const DEFAULT_DAILY_SCAN_LIMIT = 8

export const AUTOPILOT_SKIP_REASONS = [
  'quiet_hours',
  'focus',
  'daily_limit',
  'runtime_unavailable',
  'scan_error',
] as const
export type AutopilotSkipReason = (typeof AUTOPILOT_SKIP_REASONS)[number]

export type AutopilotSettingsDoc = Scope & {
  scheduleEnabled: boolean
  paused: boolean
  intervalMinutes: AutopilotIntervalMinutes
  dailyScanLimit: number
  locale: string
  scansDay?: string
  scansToday: number
  nextScanAt?: Date
  lastScanAt?: Date
  lastSkipReason?: AutopilotSkipReason
  lastSkipAt?: Date
  scanLeaseId?: string
  revision: number
  updatedAt: Date
}

export type AutopilotSettingsView = {
  scheduleEnabled: boolean
  paused: boolean
  intervalMinutes: AutopilotIntervalMinutes
  dailyScanLimit: number
  scansToday: number
  scansRemainingToday: number
  revision: number
  quietNow: boolean
  focusNow: boolean
  nextScanAt?: string
  lastScanAt?: string
  lastSkipReason?: AutopilotSkipReason
  lastSkipAt?: string
}

const intervalSchema = z.union([z.literal(15), z.literal(30), z.literal(60), z.literal(120)])
const localeSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,35}$/u)

const settingsPatchSchema = z
  .object({
    revision: z.number().int().min(0),
    scheduleEnabled: z.boolean().optional(),
    paused: z.boolean().optional(),
    intervalMinutes: intervalSchema.optional(),
    dailyScanLimit: z.number().int().min(MIN_DAILY_SCAN_LIMIT).max(MAX_DAILY_SCAN_LIMIT).optional(),
    locale: localeSchema.optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.scheduleEnabled !== undefined ||
      value.paused !== undefined ||
      value.intervalMinutes !== undefined ||
      value.dailyScanLimit !== undefined ||
      value.locale !== undefined,
    'At least one setting must be provided.',
  )

export type AutopilotSettingsPatch = z.infer<typeof settingsPatchSchema>

export const normalizeAutopilotScope = (scope: Scope): Scope => ({
  teamId: normalizeId(scope.teamId),
  userId: normalizeId(scope.userId),
})

export function parseAutopilotSettingsPatch(input: unknown): AutopilotSettingsPatch {
  const parsed = settingsPatchSchema.safeParse(input)

  if (!parsed.success) {
    throw new AppError(400, 'invalid_berga_autopilot_settings', 'Invalid scheduled check settings.')
  }

  return parsed.data
}

export function effectiveScansToday(
  doc: Pick<AutopilotSettingsDoc, 'scansDay' | 'scansToday'> | null | undefined,
  day: string,
): number {
  if (doc?.scansDay !== day) return 0

  return Math.max(0, Math.floor(doc.scansToday))
}

function optionalScheduleMeta(
  doc: AutopilotSettingsDoc | null,
  active: boolean,
): Pick<AutopilotSettingsView, 'nextScanAt' | 'lastScanAt' | 'lastSkipReason' | 'lastSkipAt'> {
  if (!doc) return {}
  const out: Pick<
    AutopilotSettingsView,
    'nextScanAt' | 'lastScanAt' | 'lastSkipReason' | 'lastSkipAt'
  > = {}

  if (active && doc.nextScanAt) out.nextScanAt = doc.nextScanAt.toISOString()
  if (doc.lastScanAt) out.lastScanAt = doc.lastScanAt.toISOString()
  if (doc.lastSkipReason) out.lastSkipReason = doc.lastSkipReason
  if (doc.lastSkipAt) out.lastSkipAt = doc.lastSkipAt.toISOString()

  return out
}

export function toSettingsView(
  doc: AutopilotSettingsDoc | null,
  briefPrefs: BriefPreferences,
  now: Date,
): AutopilotSettingsView {
  const day = localDay(now, briefPrefs.timeZone)
  const scheduleEnabled = doc?.scheduleEnabled ?? false
  const paused = doc?.paused ?? false
  const dailyScanLimit = doc?.dailyScanLimit ?? DEFAULT_DAILY_SCAN_LIMIT
  const scansToday = effectiveScansToday(doc, day)

  return {
    scheduleEnabled,
    paused,
    intervalMinutes: doc?.intervalMinutes ?? DEFAULT_INTERVAL_MINUTES,
    dailyScanLimit,
    scansToday,
    scansRemainingToday: Math.max(0, dailyScanLimit - scansToday),
    revision: doc?.revision ?? 0,
    quietNow: inQuietHours(briefPrefs, now),
    focusNow: briefPrefs.focus,
    ...optionalScheduleMeta(doc, scheduleEnabled && !paused),
  }
}

export function nextScheduleDate(
  current: AutopilotSettingsDoc | null,
  nextActive: boolean,
  intervalMinutes: AutopilotIntervalMinutes,
  now: Date,
): Date | undefined {
  if (!nextActive) return undefined
  const target = now.getTime() + intervalMinutes * MINUTE
  const wasActive = Boolean(current?.scheduleEnabled && !current.paused)

  // A mid-scan document holds the temporary claim lease in nextScanAt; use the full interval
  // instead of shortening the schedule to the lease expiry.
  if (
    wasActive &&
    !current?.scanLeaseId &&
    current?.nextScanAt &&
    current.nextScanAt.getTime() > now.getTime()
  ) {
    return new Date(Math.min(current.nextScanAt.getTime(), target))
  }

  return new Date(target)
}

/**
 * Picks the next due timestamp after a pre-scan skip. Quiet hours jump straight past
 * quietEnd and daily_limit jumps to local midnight so skipped accounts do not churn every tick.
 */
export function nextSkipScanAt(
  skip: AutopilotSkipReason,
  briefPrefs: BriefPreferences,
  intervalMinutes: number,
  now: Date,
  scansDay: string,
): Date {
  if (skip === 'daily_limit') {
    const mins = localMinutes(now, briefPrefs.timeZone)
    const waitMins = Math.min(24 * 60, Math.max(2, 1440 - mins + 1))
    let candidate = new Date(now.getTime() + waitMins * MINUTE)

    if (localDay(candidate, briefPrefs.timeZone) === scansDay) {
      candidate = new Date(candidate.getTime() + 60 * MINUTE)
    }

    return candidate
  }
  if (skip === 'quiet_hours') {
    const mins = localMinutes(now, briefPrefs.timeZone)
    const delta = (briefPrefs.quietEnd - mins + 1440) % 1440
    const waitMins = delta === 0 ? intervalMinutes : Math.min(24 * 60, delta + 1)
    let candidate = new Date(now.getTime() + waitMins * MINUTE)

    if (inQuietHours(briefPrefs, candidate)) {
      candidate = new Date(candidate.getTime() + 60 * MINUTE)
    }

    return candidate
  }

  return new Date(now.getTime() + intervalMinutes * MINUTE)
}
