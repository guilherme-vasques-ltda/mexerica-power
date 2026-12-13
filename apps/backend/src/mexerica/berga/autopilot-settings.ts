// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { inQuietHours, localDay, MINUTE } from './brief-policy'
import { isDuplicateKey, readPreferences } from './brief-store'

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

export const autopilotSettings = () =>
  db().collection<AutopilotSettingsDoc>('mexerica_berga_autopilot_settings')

export async function setupAutopilotSettings(): Promise<void> {
  await Promise.all([
    autopilotSettings().createIndex({ teamId: 1, userId: 1 }, { unique: true }),
    autopilotSettings().createIndex({ scheduleEnabled: 1, paused: 1, nextScanAt: 1 }),
  ])
}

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

export async function readAutopilotSettings(
  scope: Scope,
  now = new Date(),
): Promise<AutopilotSettingsView> {
  const [doc, brief] = await Promise.all([
    autopilotSettings().findOne({ teamId: scope.teamId, userId: scope.userId }),
    readPreferences(scope),
  ])

  return toSettingsView(doc, brief.preferences, now)
}

function nextScheduleDate(
  current: AutopilotSettingsDoc | null,
  nextActive: boolean,
  intervalMinutes: AutopilotIntervalMinutes,
  now: Date,
): Date | undefined {
  if (!nextActive) return undefined
  const target = now.getTime() + intervalMinutes * MINUTE
  const wasActive = Boolean(current?.scheduleEnabled && !current.paused)

  if (wasActive && current?.nextScanAt && current.nextScanAt.getTime() > now.getTime()) {
    return new Date(Math.min(current.nextScanAt.getTime(), target))
  }

  return new Date(target)
}

const conflictError = () =>
  new AppError(
    409,
    'berga_autopilot_settings_conflict',
    'Settings changed elsewhere. Refresh and try again.',
  )

async function createInitialSettings(
  scope: Scope,
  patch: AutopilotSettingsPatch,
  now: Date,
): Promise<AutopilotSettingsDoc> {
  const scheduleEnabled = patch.scheduleEnabled ?? false
  const paused = patch.paused ?? false
  const intervalMinutes = patch.intervalMinutes ?? DEFAULT_INTERVAL_MINUTES
  const nextScanAt = nextScheduleDate(null, scheduleEnabled && !paused, intervalMinutes, now)
  const doc: AutopilotSettingsDoc = {
    teamId: scope.teamId,
    userId: scope.userId,
    scheduleEnabled,
    paused,
    intervalMinutes,
    dailyScanLimit: patch.dailyScanLimit ?? DEFAULT_DAILY_SCAN_LIMIT,
    locale: patch.locale ?? 'en',
    scansToday: 0,
    ...(nextScanAt ? { nextScanAt } : {}),
    revision: 1,
    updatedAt: now,
  }

  try {
    await autopilotSettings().insertOne(doc)
  } catch (error) {
    if (isDuplicateKey(error)) throw conflictError()
    throw error
  }

  return doc
}

async function updateExistingSettings(
  scope: Scope,
  patch: AutopilotSettingsPatch,
  now: Date,
): Promise<AutopilotSettingsDoc> {
  const filter = { teamId: scope.teamId, userId: scope.userId, revision: patch.revision }
  const current = await autopilotSettings().findOne(filter)

  if (!current) throw conflictError()
  const scheduleEnabled = patch.scheduleEnabled ?? current.scheduleEnabled
  const paused = patch.paused ?? current.paused
  const intervalMinutes = patch.intervalMinutes ?? current.intervalMinutes
  const nextActive = scheduleEnabled && !paused
  const nextScanAt = nextScheduleDate(current, nextActive, intervalMinutes, now)
  const unset: Record<string, ''> = { scanLeaseId: '' }

  if (!nextScanAt) unset.nextScanAt = ''
  if (nextActive && (!current.scheduleEnabled || current.paused)) {
    unset.lastSkipReason = ''
    unset.lastSkipAt = ''
  }
  const updated = await autopilotSettings().findOneAndUpdate(
    filter,
    {
      $set: {
        scheduleEnabled,
        paused,
        intervalMinutes,
        dailyScanLimit: patch.dailyScanLimit ?? current.dailyScanLimit,
        locale: patch.locale ?? current.locale,
        ...(nextScanAt ? { nextScanAt } : {}),
        updatedAt: now,
      },
      $unset: unset,
      $inc: { revision: 1 },
    },
    { returnDocument: 'after' },
  )

  if (!updated) throw conflictError()

  return updated
}

/** Updates per-member scheduled check settings with optimistic revision locking. */
export async function updateAutopilotSettings(
  scope: Scope,
  rawPatch: unknown,
  now = new Date(),
): Promise<AutopilotSettingsView> {
  const patch = parseAutopilotSettingsPatch(rawPatch)
  const brief = await readPreferences(scope)
  const saved =
    patch.revision === 0
      ? await createInitialSettings(scope, patch, now)
      : await updateExistingSettings(scope, patch, now)

  return toSettingsView(saved, brief.preferences, now)
}
