// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { isShuttingDown } from '@/lib/lifecycle'
import { logError } from '@/lib/observability'

import { membershipIn, teamMembers } from '../composio-departure-marks'

import { runAutopilotDiagnostic } from './autopilot'
import {
  autopilotSettings,
  effectiveScansToday,
  setupAutopilotSettings,
} from './autopilot-settings'
import { inQuietHours, localDay, MINUTE } from './brief-policy'
import { readPreferences } from './brief-store'

import type { AutopilotSettingsDoc, AutopilotSkipReason } from './autopilot-settings'
import type { BriefPreferences } from './brief-policy'
import type { Scope } from './proposal-store'

export const SCHEDULER_TICK_MS = 60_000
export const MAX_ACCOUNTS_PER_TICK = 4
export const CLAIM_LEASE_MS = 15 * MINUTE
const RUNTIME_BACKOFF_MIN_MINUTES = 30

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

export type SchedulerDeps = {
  now: () => Date
  isShuttingDown: () => boolean
  claimDue: (now: Date) => Promise<ClaimedSchedule | null>
  checkMembership: (scope: Scope) => Promise<'active' | 'ended' | 'unknown'>
  disableEndedMember: (scope: Scope, scanLeaseId: string, now: Date) => Promise<void>
  readBriefPrefs: (scope: Scope) => Promise<BriefPreferences>
  runDiagnostic: (
    scope: Scope,
    locale: string,
  ) => Promise<{ checked: number; created: number; failed: number }>
  finishClaim: (input: FinishClaimInput) => Promise<void>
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

async function disableDepartedAccount(scope: Scope, scanLeaseId: string, now: Date): Promise<void> {
  await autopilotSettings().updateOne(
    { teamId: scope.teamId, userId: scope.userId, scanLeaseId },
    {
      $set: { scheduleEnabled: false, updatedAt: now },
      $unset: { nextScanAt: '', scanLeaseId: '' },
    },
  )
}

async function recordFallbackBudget(scope: Scope, scansDay: string, now: Date): Promise<void> {
  const inc = await autopilotSettings().updateOne(
    { teamId: scope.teamId, userId: scope.userId, scansDay },
    { $inc: { scansToday: 1 }, $set: { lastScanAt: now, updatedAt: now } },
  )

  if (inc.matchedCount === 0) {
    await autopilotSettings().updateOne(
      { teamId: scope.teamId, userId: scope.userId, scansDay: { $ne: scansDay } },
      { $set: { scansDay, scansToday: 1, lastScanAt: now, updatedAt: now } },
    )
  }
}

export async function finishScheduledClaim(input: FinishClaimInput): Promise<void> {
  const { scope, scanLeaseId, now, nextScanAt, scansDay, nextScansToday, scanned, skipReason } =
    input
  const set: Record<string, unknown> = {
    nextScanAt,
    scansDay,
    scansToday: nextScansToday,
    updatedAt: now,
  }
  const unset: Record<string, ''> = { scanLeaseId: '' }

  if (scanned) set.lastScanAt = now
  if (skipReason) {
    set.lastSkipReason = skipReason
    set.lastSkipAt = now
  } else if (scanned) {
    unset.lastSkipReason = ''
    unset.lastSkipAt = ''
  }
  const updated = await autopilotSettings().updateOne(
    {
      teamId: scope.teamId,
      userId: scope.userId,
      scheduleEnabled: true,
      paused: false,
      scanLeaseId,
    },
    { $set: set, $unset: unset },
  )

  // If the user changed settings mid-scan, keep their schedule intact while still counting spend.
  if (updated.modifiedCount === 0 && input.consumedBudget) {
    await recordFallbackBudget(scope, scansDay, now)
  }
}

const defaultDeps: SchedulerDeps = {
  now: () => new Date(),
  isShuttingDown,
  claimDue: claimDueAutopilotSchedule,
  checkMembership: async (scope) =>
    membershipIn(await teamMembers(scope.teamId), scope.userId).state,
  disableEndedMember: disableDepartedAccount,
  readBriefPrefs: async (scope) => (await readPreferences(scope)).preferences,
  // Proposals only: scheduled ticks never deliver or auto-send replies.
  runDiagnostic: (scope, locale) => runAutopilotDiagnostic(scope, locale),
  finishClaim: finishScheduledClaim,
}

const isRuntimeUnavailableError = (error: unknown): boolean =>
  error instanceof AppError && error.status === 409 && error.code.startsWith('berga_runtime_')

function preScanSkipReason(
  briefPrefs: BriefPreferences,
  usedToday: number,
  dailyLimit: number,
  now: Date,
): AutopilotSkipReason | null {
  if (briefPrefs.focus) return 'focus'
  if (inQuietHours(briefPrefs, now)) return 'quiet_hours'
  if (usedToday >= dailyLimit) return 'daily_limit'

  return null
}

async function processClaimedAccount(claimed: ClaimedSchedule, deps: SchedulerDeps): Promise<void> {
  const { account, scanLeaseId } = claimed
  const scope: Scope = { teamId: account.teamId, userId: account.userId }
  const now = deps.now()
  const intervalMs = account.intervalMinutes * MINUTE
  const membership = await deps.checkMembership(scope)

  if (membership === 'ended') {
    await deps.disableEndedMember(scope, scanLeaseId, now)

    return
  }
  const briefPrefs = await deps.readBriefPrefs(scope)
  const scansDay = localDay(now, briefPrefs.timeZone)
  const usedToday = effectiveScansToday(account, scansDay)
  const finish = (patch: Omit<FinishClaimInput, 'scope' | 'scanLeaseId' | 'scansDay'>) =>
    deps.finishClaim({ scope, scanLeaseId, scansDay, ...patch })

  if (membership !== 'active') {
    await finish({
      now,
      nextScanAt: new Date(now.getTime() + intervalMs),
      nextScansToday: usedToday,
      consumedBudget: false,
      scanned: false,
    })

    return
  }
  const skip = preScanSkipReason(briefPrefs, usedToday, account.dailyScanLimit, now)

  if (skip) {
    await finish({
      now,
      nextScanAt: new Date(now.getTime() + intervalMs),
      nextScansToday: usedToday,
      consumedBudget: false,
      scanned: false,
      skipReason: skip,
    })

    return
  }
  try {
    const result = await deps.runDiagnostic(scope, account.locale)
    const end = deps.now()
    const consumedBudget = result.checked > 0
    const allFailed = result.checked > 0 && result.failed === result.checked

    await finish({
      now: end,
      nextScanAt: new Date(end.getTime() + intervalMs),
      nextScansToday: usedToday + (consumedBudget ? 1 : 0),
      consumedBudget,
      scanned: true,
      ...(allFailed ? { skipReason: 'scan_error' as const } : {}),
    })
  } catch (error) {
    const end = deps.now()
    const runtimeDown = isRuntimeUnavailableError(error)

    if (!runtimeDown) {
      logError('mexerica.berga.autopilot_scheduled_scan_failed', error, {
        team_id: scope.teamId,
        user_id: scope.userId,
      })
    }
    const waitMs = runtimeDown
      ? Math.max(account.intervalMinutes, RUNTIME_BACKOFF_MIN_MINUTES) * MINUTE
      : intervalMs

    await finish({
      now: end,
      nextScanAt: new Date(end.getTime() + waitMs),
      nextScansToday: usedToday + (runtimeDown ? 0 : 1),
      consumedBudget: !runtimeDown,
      scanned: false,
      skipReason: runtimeDown ? 'runtime_unavailable' : 'scan_error',
    })
  }
}

let timer: ReturnType<typeof setInterval> | undefined
let inFlight: Promise<number> | null = null

async function runDueBatch(deps: SchedulerDeps): Promise<number> {
  let processed = 0

  for (let index = 0; index < MAX_ACCOUNTS_PER_TICK; index++) {
    if (deps.isShuttingDown()) break
    const claimed = await deps.claimDue(deps.now())

    if (!claimed) break
    processed += 1
    try {
      await processClaimedAccount(claimed, deps)
    } catch (error) {
      logError('mexerica.berga.autopilot_scheduler_account_failed', error, {
        team_id: claimed.account.teamId,
        user_id: claimed.account.userId,
      })
    }
  }

  return processed
}

/**
 * Claims at most four opted-in due accounts per minute, skips quiet hours, focus mode,
 * departed members and exhausted daily budgets, and runs proposals-only diagnostics.
 */
export function scanDueAutopilot(overrides: Partial<SchedulerDeps> = {}): Promise<number> {
  const deps: SchedulerDeps = { ...defaultDeps, ...overrides }

  if (inFlight || deps.isShuttingDown()) return Promise.resolve(0)
  const batch = runDueBatch(deps)

  inFlight = batch
  void batch.finally(() => {
    inFlight = null
  })

  return batch
}

export function startAutopilotScheduler(): void {
  if (timer) return
  void setupAutopilotSettings().catch((error: unknown) => {
    logError('mexerica.berga.autopilot_settings_index_failed', error)
  })
  timer = setInterval(() => {
    void scanDueAutopilot().catch((error: unknown) => {
      logError('mexerica.berga.autopilot_scheduler_tick_failed', error)
    })
  }, SCHEDULER_TICK_MS)
  timer.unref()
}

export function stopAutopilotScheduler(): void {
  if (timer) clearInterval(timer)
  timer = undefined
}
