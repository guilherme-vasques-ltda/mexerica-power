// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import {
  DEFAULT_DAILY_SCAN_LIMIT,
  DEFAULT_INTERVAL_MINUTES,
  nextScheduleDate,
  normalizeAutopilotScope,
  parseAutopilotSettingsPatch,
  toSettingsView,
} from './autopilot-settings-policy'
import { MINUTE } from './brief-policy'
import { isDuplicateKey, readPreferences } from './brief-store'

import type {
  AutopilotSettingsDoc,
  AutopilotSettingsPatch,
  AutopilotSettingsView,
  AutopilotSkipReason,
} from './autopilot-settings-policy'
import type { Scope } from './proposal-store'

export {
  AUTOPILOT_INTERVAL_OPTIONS,
  AUTOPILOT_SKIP_REASONS,
  DEFAULT_DAILY_SCAN_LIMIT,
  DEFAULT_INTERVAL_MINUTES,
  effectiveScansToday,
  MAX_DAILY_SCAN_LIMIT,
  MIN_DAILY_SCAN_LIMIT,
  nextScheduleDate,
  nextSkipScanAt,
  normalizeAutopilotScope,
  parseAutopilotSettingsPatch,
  toSettingsView,
} from './autopilot-settings-policy'
export type {
  AutopilotIntervalMinutes,
  AutopilotSettingsDoc,
  AutopilotSettingsPatch,
  AutopilotSettingsView,
  AutopilotSkipReason,
} from './autopilot-settings-policy'

const MAX_CAS_ATTEMPTS = 2

export const CLAIM_LEASE_MS = 15 * MINUTE

export type ClaimedSchedule = { account: AutopilotSettingsDoc; scanLeaseId: string }

export type FinishClaimInput = {
  scope: Scope
  scanLeaseId: string
  now: Date
  nextScanAt: Date
  scansDay: string
  nextScansToday: number
  consumedBudget: boolean
  scanned: boolean
  skipReason?: AutopilotSkipReason
}

export const autopilotSettings = () =>
  db().collection<AutopilotSettingsDoc>('mexerica_berga_autopilot_settings')

export async function setupAutopilotSettings(): Promise<void> {
  await Promise.all([
    autopilotSettings().createIndex({ teamId: 1, userId: 1 }, { unique: true }),
    autopilotSettings().createIndex({ scheduleEnabled: 1, paused: 1, nextScanAt: 1 }),
  ])
}

export async function readAutopilotSettings(
  scope: Scope,
  now = new Date(),
): Promise<AutopilotSettingsView> {
  const normalized = normalizeAutopilotScope(scope)
  const [doc, brief] = await Promise.all([
    autopilotSettings().findOne({ teamId: normalized.teamId, userId: normalized.userId }),
    readPreferences(normalized),
  ])

  return toSettingsView(doc, brief.preferences, now)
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

function buildUpdatePayload(
  current: AutopilotSettingsDoc,
  patch: AutopilotSettingsPatch,
  now: Date,
) {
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

  return {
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
  }
}

async function updateExistingSettings(
  scope: Scope,
  patch: AutopilotSettingsPatch,
  now: Date,
): Promise<AutopilotSettingsDoc> {
  const filter = { teamId: scope.teamId, userId: scope.userId, revision: patch.revision }

  for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt++) {
    const current = await autopilotSettings().findOne(filter)

    if (!current) throw conflictError()
    // Include nextScanAt and scanLeaseId in the CAS filter so a concurrent scheduler claim
    // cannot be overwritten with a stale pre-claim nextScanAt; retry once if only the claim moved.
    const casFilter = {
      ...filter,
      scanLeaseId: current.scanLeaseId ?? { $exists: false },
      nextScanAt: current.nextScanAt ?? { $exists: false },
    }
    const updated = await autopilotSettings().findOneAndUpdate(
      casFilter,
      buildUpdatePayload(current, patch, now),
      { returnDocument: 'after' },
    )

    if (updated) return updated
  }
  throw conflictError()
}

/** Updates per-member scheduled check settings with optimistic revision locking. */
export async function updateAutopilotSettings(
  scope: Scope,
  rawPatch: unknown,
  now = new Date(),
): Promise<AutopilotSettingsView> {
  const normalized = normalizeAutopilotScope(scope)
  const patch = parseAutopilotSettingsPatch(rawPatch)
  const brief = await readPreferences(normalized)
  const saved =
    patch.revision === 0
      ? await createInitialSettings(normalized, patch, now)
      : await updateExistingSettings(normalized, patch, now)

  return toSettingsView(saved, brief.preferences, now)
}

export async function claimDueAutopilotSchedule(now = new Date()): Promise<ClaimedSchedule | null> {
  const scanLeaseId = randomUUID()
  const leaseUntil = new Date(now.getTime() + CLAIM_LEASE_MS)
  const account = await autopilotSettings().findOneAndUpdate(
    { scheduleEnabled: true, paused: false, nextScanAt: { $lte: now } },
    { $set: { nextScanAt: leaseUntil, scanLeaseId, updatedAt: now } },
    { sort: { nextScanAt: 1 }, returnDocument: 'after' },
  )

  return account ? { account, scanLeaseId } : null
}

export async function disableDepartedAccount(
  scope: Scope,
  scanLeaseId: string,
  now: Date,
): Promise<void> {
  const { teamId, userId } = normalizeAutopilotScope(scope)

  await autopilotSettings().updateOne(
    { teamId, userId, scanLeaseId },
    {
      $set: { scheduleEnabled: false, updatedAt: now },
      $unset: { nextScanAt: '', scanLeaseId: '' },
    },
  )
}

const atomicScansTodayExpr = (scansDay: string, increment: boolean) =>
  increment
    ? {
        $cond: [
          { $eq: ['$scansDay', scansDay] },
          { $add: [{ $ifNull: ['$scansToday', 0] }, 1] },
          1,
        ],
      }
    : {
        $cond: [{ $eq: ['$scansDay', scansDay] }, { $ifNull: ['$scansToday', 0] }, 0],
      }

async function recordFallbackBudget(scope: Scope, scansDay: string, now: Date): Promise<void> {
  const { teamId, userId } = normalizeAutopilotScope(scope)

  // A stale lease must never roll a newer local day's budget back to yesterday.
  await autopilotSettings().updateOne({ teamId, userId, scansDay: { $not: { $gt: scansDay } } }, [
    {
      $set: {
        scansToday: atomicScansTodayExpr(scansDay, true),
        scansDay,
        lastScanAt: { $max: ['$lastScanAt', now] },
        updatedAt: { $max: ['$updatedAt', now] },
      },
    },
  ])
}

export async function finishScheduledClaim(input: FinishClaimInput): Promise<void> {
  const { scanLeaseId, now, nextScanAt, scansDay, consumedBudget, scanned, skipReason } = input
  const { teamId, userId } = normalizeAutopilotScope(input.scope)
  const set: Record<string, unknown> = { nextScanAt, scansDay, updatedAt: now }
  const unsetFields = ['scanLeaseId']

  if (scanned) set.lastScanAt = now
  if (skipReason) {
    set.lastSkipReason = skipReason
    set.lastSkipAt = now
  } else if (scanned) {
    unsetFields.push('lastSkipReason', 'lastSkipAt')
  }
  const updated = await autopilotSettings().updateOne(
    { teamId, userId, scheduleEnabled: true, paused: false, scanLeaseId },
    [
      { $set: { scansToday: atomicScansTodayExpr(scansDay, consumedBudget) } },
      { $set: set },
      { $unset: unsetFields },
    ],
  )

  // If the user changed settings mid-scan, keep their schedule intact while still counting spend.
  if (updated.modifiedCount === 0 && consumedBudget) {
    await recordFallbackBudget(input.scope, scansDay, now)
  }
}
