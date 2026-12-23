// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { effectiveDailyAutoSendLimit } from './autopilot-auto-limit'
import { patchedGuardLimits, resumeGuards } from './autopilot-guards-policy'
import { reviewTransition } from './autopilot-review-policy'
import { recordScheduleEvent } from './autopilot-schedule-events'
import { applyAutopilotKillSwitch, autopilotSettings } from './autopilot-scheduler-store'
import {
  DEFAULT_COOLDOWN_MINUTES,
  DEFAULT_DAILY_SCAN_LIMIT,
  DEFAULT_INTERVAL_MINUTES,
  isRestrictiveKillSwitchPatch,
  nextScheduleDate,
  normalizeAutopilotScope,
  parseAutopilotSettingsPatch,
  toSettingsView,
} from './autopilot-settings-policy'
import { isDuplicateKey, readPreferences } from './brief-store'

import type {
  AutopilotSettingsDoc,
  AutopilotSettingsPatch,
  AutopilotSettingsView,
} from './autopilot-settings-policy'
import type { Scope } from './proposal-store'

export {
  autopilotSettings,
  CLAIM_LEASE_MS,
  claimDueAutopilotSchedule,
  disableDepartedAccount,
  finishScheduledClaim,
  recordAutoSendSuccess,
  refundAutoSendSlot,
  reserveAutoSendSlot,
} from './autopilot-scheduler-store'
export type { ClaimedSchedule, FinishClaimInput } from './autopilot-scheduler-store'
export {
  DEFAULT_COOLDOWN_MINUTES,
  DEFAULT_DAILY_SCAN_LIMIT,
  DEFAULT_INTERVAL_MINUTES,
  effectiveAutoSendsToday,
  effectiveScansToday,
  isRestrictiveKillSwitchPatch,
  nextScheduleDate,
  nextSkipScanAt,
  normalizeAutopilotScope,
  parseAutopilotSettingsPatch,
  toSettingsView,
} from './autopilot-settings-policy'
export type {
  AutopilotCooldownMinutes,
  AutopilotIntervalMinutes,
  AutopilotSettingsDoc,
  AutopilotSettingsPatch,
  AutopilotSettingsView,
  AutopilotSkipReason,
} from './autopilot-settings-policy'

const MAX_CAS_ATTEMPTS = 2

export async function setupAutopilotSettings(): Promise<void> {
  await Promise.all([
    autopilotSettings().createIndex({ teamId: 1, userId: 1 }, { unique: true }),
    autopilotSettings().createIndex({ scheduleEnabled: 1, paused: 1, nextScanAt: 1 }),
  ])
}

export async function readAutopilotSettingsDoc(scope: Scope): Promise<AutopilotSettingsDoc | null> {
  const normalized = normalizeAutopilotScope(scope)

  return autopilotSettings().findOne({ teamId: normalized.teamId, userId: normalized.userId })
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

  return toSettingsView(
    doc,
    brief.preferences,
    now,
    config.mexericaBergaAutopilot.autonomousEnabled,
  )
}

const conflictError = () =>
  new AppError(
    409,
    'berga_autopilot_settings_conflict',
    'Settings changed elsewhere. Refresh and try again.',
  )

function assertAutoAllowed(scheduleEnabled: boolean, requestedAuto: boolean | undefined): void {
  if (requestedAuto !== true) return
  if (!config.mexericaBergaAutopilot.autonomousEnabled) {
    throw new AppError(
      409,
      'berga_autopilot_auto_disabled',
      'Bounded autonomous replies are disabled on this server.',
    )
  }
  if (!scheduleEnabled) {
    throw new AppError(
      400,
      'invalid_berga_autopilot_settings',
      'Enable automatic checks before enabling autonomous replies.',
    )
  }
}

async function createInitialSettings(
  scope: Scope,
  patch: AutopilotSettingsPatch,
  now: Date,
): Promise<AutopilotSettingsDoc> {
  const scheduleEnabled = patch.scheduleEnabled ?? false
  const paused = patch.paused ?? false

  assertAutoAllowed(scheduleEnabled, patch.autonomousEnabled)
  const autonomousEnabled = scheduleEnabled && patch.autonomousEnabled === true
  const intervalMinutes = patch.intervalMinutes ?? DEFAULT_INTERVAL_MINUTES
  const nextScanAt = nextScheduleDate(null, scheduleEnabled && !paused, intervalMinutes, now)
  const doc: AutopilotSettingsDoc = {
    teamId: scope.teamId,
    userId: scope.userId,
    scheduleEnabled,
    paused,
    intervalMinutes,
    dailyScanLimit: patch.dailyScanLimit ?? DEFAULT_DAILY_SCAN_LIMIT,
    autonomousEnabled,
    ...(autonomousEnabled ? { autonomousEnabledAt: now } : {}),
    dailyAutoSendLimit: effectiveDailyAutoSendLimit(patch.dailyAutoSendLimit),
    cooldownMinutes: patch.cooldownMinutes ?? DEFAULT_COOLDOWN_MINUTES,
    autoSendsToday: 0,
    ...patchedGuardLimits(null, patch),
    locale: patch.locale ?? 'en',
    scansToday: 0,
    ...(nextScanAt ? { nextScanAt } : {}),
    revision: 1,
    updatedAt: now,
  }

  try {
    await autopilotSettings().insertOne(doc)
  } catch (error) {
    if (isDuplicateKey(error)) {
      if (isRestrictiveKillSwitchPatch(patch)) {
        return updateExistingSettings(scope, patch, now)
      }
      throw conflictError()
    }
    throw error
  }

  return doc
}

function resolveAutoUpdate(
  current: AutopilotSettingsDoc,
  patch: AutopilotSettingsPatch,
  scheduleEnabled: boolean,
  now: Date,
) {
  assertAutoAllowed(scheduleEnabled, patch.autonomousEnabled)
  // Disabling the schedule also revokes autonomous replies so re-enabling checks later
  // never silently turns autonomous sending back on without fresh consent.
  const wasAuto = current.autonomousEnabled === true
  const autonomousEnabled = scheduleEnabled ? (patch.autonomousEnabled ?? wasAuto) : false
  const set: Record<string, unknown> = {
    autonomousEnabled,
    dailyAutoSendLimit: effectiveDailyAutoSendLimit(
      patch.dailyAutoSendLimit ?? current.dailyAutoSendLimit,
    ),
    cooldownMinutes: patch.cooldownMinutes ?? current.cooldownMinutes ?? DEFAULT_COOLDOWN_MINUTES,
  }
  const unset: Record<string, ''> = {}

  if (autonomousEnabled && (!wasAuto || !current.autonomousEnabledAt)) {
    set.autonomousEnabledAt = now
  } else if (!autonomousEnabled) {
    unset.autonomousEnabledAt = ''
  }

  return { set, unset }
}

function buildUpdatePayload(
  current: AutopilotSettingsDoc,
  patch: AutopilotSettingsPatch,
  now: Date,
) {
  const scheduleEnabled = patch.scheduleEnabled ?? current.scheduleEnabled
  const paused = patch.paused ?? current.paused
  const auto = resolveAutoUpdate(current, patch, scheduleEnabled, now)
  const intervalMinutes = patch.intervalMinutes ?? current.intervalMinutes
  const nextActive = scheduleEnabled && !paused
  const nextScanAt = nextScheduleDate(current, nextActive, intervalMinutes, now)
  const resume = resumeGuards(current, paused, now)
  const review = reviewTransition(current, nextActive, now)
  const unset: Record<string, ''> = {
    scanLeaseId: '',
    scanDueAt: '',
    ...auto.unset,
    ...resume.unset,
    ...review.unset,
  }
  const set: Record<string, unknown> = {
    scheduleEnabled,
    paused,
    intervalMinutes,
    dailyScanLimit: patch.dailyScanLimit ?? current.dailyScanLimit,
    ...auto.set,
    ...patchedGuardLimits(current, patch),
    ...resume.set,
    ...review.set,
    locale: patch.locale ?? current.locale,
    updatedAt: now,
  }

  if (nextScanAt) set.nextScanAt = nextScanAt
  else unset.nextScanAt = ''
  if (nextActive && (!current.scheduleEnabled || current.paused)) {
    unset.lastSkipReason = ''
    unset.lastSkipAt = ''
  }

  return { $set: set, $unset: unset, $inc: { revision: 1 } }
}

async function updateExistingSettings(
  scope: Scope,
  patch: AutopilotSettingsPatch,
  now: Date,
): Promise<AutopilotSettingsDoc> {
  if (isRestrictiveKillSwitchPatch(patch)) {
    const updated = await applyAutopilotKillSwitch(scope, patch, now)

    if (!updated) throw conflictError()

    return updated
  }
  for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt++) {
    const current = await autopilotSettings().findOne({ ...scope, revision: patch.revision })

    if (!current) throw conflictError()
    // A concurrent scheduler claim may have changed the lease without changing the revision.
    const casFilter = {
      teamId: scope.teamId,
      userId: scope.userId,
      revision: current.revision,
      scanLeaseId: current.scanLeaseId ?? { $exists: false },
      nextScanAt: current.nextScanAt ?? { $exists: false },
    }
    const updated = await autopilotSettings().findOneAndUpdate(
      casFilter,
      buildUpdatePayload(current, patch, now),
      { returnDocument: 'after' },
    )

    if (updated) {
      if (current.pausedReason && current.paused && !updated.paused) {
        await recordScheduleEvent(scope, { event: 'resumed' }, now)
      }

      return updated
    }
  }
  throw conflictError()
}

/** Updates per-member scheduled check and bounded autonomy settings with optimistic revision locking. */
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

  return toSettingsView(
    saved,
    brief.preferences,
    now,
    config.mexericaBergaAutopilot.autonomousEnabled,
  )
}
