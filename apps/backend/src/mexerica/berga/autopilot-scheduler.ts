// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { config } from '@/config'
import { isShuttingDown } from '@/lib/lifecycle'
import { logError } from '@/lib/observability'

import { membershipIn, teamMembers } from '../composio-departure-marks'

import { isRuntimeConfigError } from './autopilot'
import { runAutonomousNudges } from './autopilot-auto'
import { pauseForUnreadNotices, runScheduledDiagnostic } from './autopilot-guards'
import { lateDueAt } from './autopilot-guards-policy'
import {
  claimDueAutopilotSchedule,
  disableDepartedAccount,
  effectiveScansToday,
  finishScheduledClaim,
  nextSkipScanAt,
  normalizeAutopilotScope,
  setupAutopilotSettings,
} from './autopilot-settings'
import { inQuietHours, localDay, MINUTE } from './brief-policy'
import { readPreferences } from './brief-store'
import { setupDirectorScheduler, tickDirectors } from './director-scheduler'

import type { AutopilotSkipReason, ClaimedSchedule, FinishClaimInput } from './autopilot-settings'
import type { BriefPreferences } from './brief-policy'
import type { Scope } from './proposal-store'

export {
  CLAIM_LEASE_MS,
  claimDueAutopilotSchedule,
  finishScheduledClaim,
} from './autopilot-settings'
export type { ClaimedSchedule, FinishClaimInput } from './autopilot-settings'

export const SCHEDULER_TICK_MS = 60_000
export const MAX_ACCOUNTS_PER_TICK = 4
export const MAX_CLAIMS_PER_TICK = 32
const RUNTIME_BACKOFF_MIN_MINUTES = 30
const SHUTDOWN_DRAIN_MS = 5_000

export type SchedulerDeps = {
  now: () => Date
  isShuttingDown: () => boolean
  claimDue: (now: Date) => Promise<ClaimedSchedule | null>
  checkMembership: (scope: Scope) => Promise<'active' | 'ended' | 'unknown'>
  disableEndedMember: (scope: Scope, scanLeaseId: string, now: Date) => Promise<void>
  readBriefPrefs: (scope: Scope) => Promise<BriefPreferences>
  pauseIfUnread: (claimed: ClaimedSchedule, now: Date) => Promise<boolean>
  runDiagnostic: (
    scope: Scope,
    locale: string,
    onCreated?: (proposalId: string) => void,
  ) => Promise<{ checked: number; created: number; failed: number }>
  runAutoNudges: (
    scope: Scope,
    proposalIds: string[],
    locale: string,
  ) => Promise<{ sent: number; refused: number }>
  finishClaim: (input: FinishClaimInput) => Promise<void>
}

const defaultDeps: SchedulerDeps = {
  now: () => new Date(),
  isShuttingDown,
  claimDue: claimDueAutopilotSchedule,
  checkMembership: async (scope) =>
    membershipIn(await teamMembers(scope.teamId), scope.userId).state,
  disableEndedMember: disableDepartedAccount,
  readBriefPrefs: async (scope) => (await readPreferences(scope)).preferences,
  pauseIfUnread: pauseForUnreadNotices,
  // Diagnostic stays proposals-only; autonomous nudges only run through autopilot-auto.ts
  // with explicit member opt-in, fresh kill-switch check, and server-issued scoped grants.
  runDiagnostic: runScheduledDiagnostic,
  runAutoNudges: runAutonomousNudges,
  finishClaim: finishScheduledClaim,
}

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

async function maybeRunAutoNudges(
  account: ClaimedSchedule['account'],
  scope: Scope,
  createdIds: string[],
  deps: SchedulerDeps,
): Promise<void> {
  if (
    account.autonomousEnabled !== true ||
    !config.mexericaBergaAutopilot.autonomousEnabled ||
    createdIds.length === 0 ||
    deps.isShuttingDown()
  ) {
    return
  }
  try {
    await deps.runAutoNudges(scope, createdIds, account.locale)
  } catch (error) {
    logError('mexerica.berga.autopilot_auto_nudge_batch_failed', error, {
      team_id: scope.teamId,
      user_id: scope.userId,
    })
  }
}

async function processClaimedAccount(
  claimed: ClaimedSchedule,
  deps: SchedulerDeps,
): Promise<boolean> {
  const { account, scanLeaseId } = claimed
  const scope: Scope = normalizeAutopilotScope({ teamId: account.teamId, userId: account.userId })
  const now = deps.now()
  const intervalMs = account.intervalMinutes * MINUTE
  const membership = await deps.checkMembership(scope)

  if (membership === 'ended') {
    await deps.disableEndedMember(scope, scanLeaseId, now)

    return false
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

    return false
  }
  const skip = preScanSkipReason(briefPrefs, usedToday, account.dailyScanLimit, now)

  if (skip) {
    await finish({
      now,
      nextScanAt: nextSkipScanAt(skip, briefPrefs, account.intervalMinutes, now, scansDay),
      nextScansToday: usedToday,
      consumedBudget: false,
      scanned: false,
      skipReason: skip,
    })

    return false
  }
  if (await deps.pauseIfUnread(claimed, now)) return false
  let result: Awaited<ReturnType<SchedulerDeps['runDiagnostic']>>
  const createdIds: string[] = []

  try {
    result = await deps.runDiagnostic(scope, account.locale, (id) => createdIds.push(id))
  } catch (error) {
    const end = deps.now()
    const runtimeDown = isRuntimeConfigError(error)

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

    return true
  }
  // A lost write acknowledgement is not a diagnostic failure. Finishing twice
  // would also charge the fallback budget after the first write released the lease.
  await maybeRunAutoNudges(account, scope, createdIds, deps)
  const end = deps.now()
  const consumedBudget = result.checked > 0
  const allFailed = result.checked > 0 && result.failed === result.checked

  await finish({
    now: end,
    nextScanAt: new Date(end.getTime() + intervalMs),
    nextScansToday: usedToday + (consumedBudget ? 1 : 0),
    consumedBudget,
    scanned: true,
    lateDueAt: lateDueAt(account, now),
    ...(allFailed ? { skipReason: 'scan_error' } : {}),
  })

  return true
}

let timer: ReturnType<typeof setInterval> | undefined
let inFlight: Promise<number> | null = null

async function runDueBatch(deps: SchedulerDeps): Promise<number> {
  let claimedCount = 0
  let diagnosticsRun = 0

  while (diagnosticsRun < MAX_ACCOUNTS_PER_TICK && claimedCount < MAX_CLAIMS_PER_TICK) {
    if (deps.isShuttingDown()) break
    const claimed = await deps.claimDue(deps.now())

    if (!claimed) break
    claimedCount += 1
    try {
      const ran = await processClaimedAccount(claimed, deps)

      if (ran) diagnosticsRun += 1
    } catch (error) {
      diagnosticsRun += 1
      logError('mexerica.berga.autopilot_scheduler_account_failed', error, {
        team_id: claimed.account.teamId,
        user_id: claimed.account.userId,
      })
    }
  }

  return claimedCount
}

/**
 * Claims opted-in due accounts per minute, skips quiet hours, focus mode, departed members
 * and exhausted daily budgets (without starving active accounts), and runs proposals-only diagnostics.
 */
export function scanDueAutopilot(overrides: Partial<SchedulerDeps> = {}): Promise<number> {
  const deps: SchedulerDeps = { ...defaultDeps, ...overrides }

  if (inFlight || deps.isShuttingDown()) return Promise.resolve(0)
  inFlight = runDueBatch(deps).finally(() => {
    inFlight = null
  })

  return inFlight
}

export function startAutopilotScheduler(): void {
  const { schedulerEnabled, directorEnabled } = config.mexericaBergaAutopilot

  if (timer || (!schedulerEnabled && !directorEnabled)) return
  if (schedulerEnabled) {
    void setupAutopilotSettings().catch((error: unknown) => {
      logError('mexerica.berga.autopilot_settings_index_failed', error)
    })
  }
  if (directorEnabled) {
    void setupDirectorScheduler().catch((error: unknown) => {
      logError('mexerica.berga.director_index_failed', error)
    })
  }
  timer = setInterval(() => {
    if (schedulerEnabled) {
      void scanDueAutopilot().catch((error: unknown) => {
        logError('mexerica.berga.autopilot_scheduler_tick_failed', error)
      })
    }
    void tickDirectors().catch((error: unknown) => {
      logError('mexerica.berga.director_tick_failed', error)
    })
  }, SCHEDULER_TICK_MS)
  timer.unref()
}

export async function stopAutopilotScheduler(timeoutMs = SHUTDOWN_DRAIN_MS): Promise<void> {
  if (timer) clearInterval(timer)
  timer = undefined
  const pending = inFlight

  if (!pending) return
  let guard: ReturnType<typeof setTimeout> | undefined

  await Promise.race([
    pending.catch(() => 0),
    new Promise<void>((resolve) => {
      guard = setTimeout(resolve, timeoutMs)
      guard.unref()
    }),
  ])
  if (guard) clearTimeout(guard)
}
