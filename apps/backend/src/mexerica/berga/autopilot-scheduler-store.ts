// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { db } from '@/lib/db'

import { DEFAULT_DAILY_AUTO_SEND_LIMIT, MAX_DAILY_AUTO_SEND_LIMIT } from './autopilot-auto-limit'
import { PAUSE_REASON_UNSET } from './autopilot-guards-policy'
import { countedScan, REVIEW_CLOSED, reviewClaimStage } from './autopilot-review-policy'
import { recordScheduleEvent } from './autopilot-schedule-events'
import { normalizeAutopilotScope } from './autopilot-settings-policy'
import { MINUTE } from './brief-policy'

import type {
  AutopilotSettingsDoc,
  AutopilotSettingsPatch,
  AutopilotSkipReason,
} from './autopilot-settings-policy'
import type { Scope } from './proposal-store'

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
  /** When this round was due, if it ran at least one whole interval late. */
  lateDueAt?: Date
}

export const autopilotSettings = () =>
  db().collection<AutopilotSettingsDoc>('mexerica_berga_autopilot_settings')

// Only write restrictive fields. Concurrent pauses and revocations must compose without CAS retries.
export async function applyAutopilotKillSwitch(
  scope: Scope,
  patch: AutopilotSettingsPatch,
  now: Date,
): Promise<AutopilotSettingsDoc | null> {
  const disable = patch.scheduleEnabled === false
  const pause = patch.paused === true
  const revoke = disable || patch.autonomousEnabled === false

  return autopilotSettings().findOneAndUpdate(
    normalizeAutopilotScope(scope),
    {
      $set: {
        ...(disable ? { scheduleEnabled: false } : {}),
        ...(pause ? { paused: true } : {}),
        ...(revoke ? { autonomousEnabled: false } : {}),
        ...(patch.locale ? { locale: patch.locale } : {}),
      },
      $unset: {
        ...(disable || pause
          ? { nextScanAt: '', scanLeaseId: '', scanDueAt: '', ...REVIEW_CLOSED }
          : {}),
        ...(pause ? PAUSE_REASON_UNSET : {}),
        ...(revoke ? { autonomousEnabledAt: '' } : {}),
      },
      $inc: { revision: 1 },
      $max: { updatedAt: now },
      ...(disable || pause ? { $min: { reviewHeldAt: now } } : {}),
    },
    { returnDocument: 'after' },
  )
}

export async function claimDueAutopilotSchedule(now = new Date()): Promise<ClaimedSchedule | null> {
  const scanLeaseId = randomUUID()
  const leaseUntil = new Date(now.getTime() + CLAIM_LEASE_MS)
  const account = await autopilotSettings().findOneAndUpdate(
    { scheduleEnabled: true, paused: false, nextScanAt: { $lte: now } },
    [
      // A round that never ran, for a crash or an offline computer, keeps its first due time.
      { $set: { scanDueAt: { $ifNull: ['$scanDueAt', '$nextScanAt'] } } },
      reviewClaimStage(now),
      { $set: { nextScanAt: leaseUntil, scanLeaseId, updatedAt: now } },
    ],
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
      $set: {
        scheduleEnabled: false,
        autonomousEnabled: false,
        reviewHeldAt: now,
        updatedAt: now,
      },
      $unset: {
        nextScanAt: '',
        scanLeaseId: '',
        scanDueAt: '',
        autonomousEnabledAt: '',
        ...REVIEW_CLOSED,
      },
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

async function recordFallbackBudget(
  scope: Scope,
  scansDay: string,
  now: Date,
  scanned: boolean,
): Promise<void> {
  const { teamId, userId } = normalizeAutopilotScope(scope)

  // A stale lease must never roll a newer local day's budget back to yesterday.
  await autopilotSettings().updateOne({ teamId, userId, scansDay: { $not: { $gt: scansDay } } }, [
    {
      $set: {
        scansToday: atomicScansTodayExpr(scansDay, true),
        scansDay,
        lastScanAt: { $max: ['$lastScanAt', now] },
        updatedAt: { $max: ['$updatedAt', now] },
        ...(scanned ? countedScan : {}),
      },
    },
  ])
}

export async function finishScheduledClaim(input: FinishClaimInput): Promise<void> {
  const { scanLeaseId, now, nextScanAt, scansDay, consumedBudget, scanned, skipReason } = input
  const { teamId, userId } = normalizeAutopilotScope(input.scope)
  const set: Record<string, unknown> = { nextScanAt, scansDay, updatedAt: now }
  const unsetFields = ['scanLeaseId']

  if (scanned) {
    set.lastScanAt = now
    if (input.lateDueAt) set.lastScanDueAt = input.lateDueAt
    else unsetFields.push('lastScanDueAt')
  }
  // The member's own limits move a round; only an outside cause leaves it overdue.
  if (scanned || (skipReason && skipReason !== 'runtime_unavailable')) unsetFields.push('scanDueAt')
  if (skipReason) {
    set.lastSkipReason = skipReason
    set.lastSkipAt = now
  } else if (scanned) {
    unsetFields.push('lastSkipReason', 'lastSkipAt')
  }
  const updated = await autopilotSettings().updateOne(
    { teamId, userId, scheduleEnabled: true, paused: false, scanLeaseId },
    [
      {
        $set: {
          scansToday: atomicScansTodayExpr(scansDay, consumedBudget),
          ...(scanned ? countedScan : {}),
        },
      },
      { $set: set },
      { $unset: unsetFields },
    ],
  )

  if (updated.modifiedCount === 1 && scanned && input.lateDueAt) {
    await recordScheduleEvent(input.scope, { event: 'late_round', dueAt: input.lateDueAt }, now)
  }

  // If the user changed settings mid-scan, keep their schedule intact while still counting spend.
  if (updated.modifiedCount === 0 && consumedBudget) {
    await recordFallbackBudget(input.scope, scansDay, now, scanned)
  }
}

/**
 * Atomically reserves one daily autonomous reply slot only while the schedule and bounded
 * autonomous mode remain active under the same consent timestamp, unpaused, and strictly below
 * the member's daily cap.
 */
export async function reserveAutoSendSlot(
  scope: Scope,
  autoSendsDay: string,
  expectedAutonomousEnabledAt: Date,
  now = new Date(),
): Promise<boolean> {
  const { teamId, userId } = normalizeAutopilotScope(scope)
  const updated = await autopilotSettings().updateOne(
    {
      teamId,
      userId,
      scheduleEnabled: true,
      paused: false,
      autonomousEnabled: true,
      autonomousEnabledAt: expectedAutonomousEnabledAt,
      autoSendsDay: { $not: { $gt: autoSendsDay } },
      $expr: {
        $lt: [
          {
            $cond: [
              { $eq: ['$autoSendsDay', autoSendsDay] },
              { $ifNull: ['$autoSendsToday', 0] },
              0,
            ],
          },
          {
            $min: [
              { $ifNull: ['$dailyAutoSendLimit', DEFAULT_DAILY_AUTO_SEND_LIMIT] },
              MAX_DAILY_AUTO_SEND_LIMIT,
            ],
          },
        ],
      },
    },
    [
      {
        $set: {
          autoSendsToday: {
            $cond: [
              { $eq: ['$autoSendsDay', autoSendsDay] },
              { $add: [{ $ifNull: ['$autoSendsToday', 0] }, 1] },
              1,
            ],
          },
        },
      },
      {
        $set: {
          autoSendsDay,
          updatedAt: { $max: ['$updatedAt', now] },
        },
      },
    ],
  )

  return updated.modifiedCount === 1
}

/** Stamps `lastAutoSendAt` only after an autonomous reply is actually accepted for delivery. */
export async function recordAutoSendSuccess(scope: Scope, now = new Date()): Promise<void> {
  const { teamId, userId } = normalizeAutopilotScope(scope)

  await autopilotSettings().updateOne(
    { teamId, userId },
    { $max: { lastAutoSendAt: now, updatedAt: now } },
  )
}

/** Refunds a reserved daily slot only when delivery was cleanly refused before starting a turn. */
export async function refundAutoSendSlot(
  scope: Scope,
  autoSendsDay: string,
  now = new Date(),
): Promise<void> {
  const { teamId, userId } = normalizeAutopilotScope(scope)

  await autopilotSettings().updateOne(
    { teamId, userId, autoSendsDay, autoSendsToday: { $gt: 0 } },
    { $inc: { autoSendsToday: -1 }, $max: { updatedAt: now } },
  )
}
