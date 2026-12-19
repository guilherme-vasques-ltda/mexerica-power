// Wakes the Director of every enrolled person when their interval comes, a few per minute, from
// the same server loop as the stalled-task check. A departed member's Director turns off.
import { config } from '@/config'
import { isShuttingDown } from '@/lib/lifecycle'
import { logError } from '@/lib/observability'

import { membershipIn, teamMembers } from '../composio-departure-marks'

import { MINUTE } from './brief-policy'
import { completeWake } from './director'
import { claimDueDirector, directorKey, directors, setupDirector } from './director-store'
import { defaultWakeDeps } from './director-wake'

import type { DirectorDoc } from './director-store'
import type { WakeDeps } from './director-wake'
import type { Scope } from './proposal-store'

export const MAX_DIRECTORS_PER_TICK = 4

export type DirectorSchedulerDeps = {
  now: () => Date
  isShuttingDown: () => boolean
  claimDue: (now: Date) => Promise<{ doc: DirectorDoc; leaseId: string } | null>
  checkMembership: (scope: Scope) => Promise<'active' | 'ended' | 'unknown'>
  wake: WakeDeps
}

const defaultDeps: DirectorSchedulerDeps = {
  now: () => new Date(),
  isShuttingDown,
  claimDue: claimDueDirector,
  checkMembership: async (scope) =>
    membershipIn(await teamMembers(scope.teamId), scope.userId).state,
  wake: defaultWakeDeps,
}

async function release(scope: Scope, leaseId: string, patch: Record<string, unknown>) {
  await directors().updateOne(
    { ...directorKey(scope), wakeLeaseId: leaseId },
    { $set: patch, $unset: { wakeLeaseId: '' } },
  )
}

async function wakeOne(claim: { doc: DirectorDoc; leaseId: string }, deps: DirectorSchedulerDeps) {
  const scope = { teamId: claim.doc.teamId, userId: claim.doc.userId }
  const now = deps.now()
  const membership = await deps.checkMembership(scope)

  if (membership === 'ended') {
    await release(scope, claim.leaseId, { 'settings.mode': 'off', updatedAt: now })

    return
  }
  if (membership !== 'active') {
    await release(scope, claim.leaseId, {
      nextWakeAt: new Date(now.getTime() + claim.doc.settings.intervalMinutes * MINUTE),
    })

    return
  }
  await completeWake(scope, claim, false, 'schedule', deps.wake)
}

export async function wakeDueDirectors(
  overrides: Partial<DirectorSchedulerDeps> = {},
): Promise<number> {
  const deps: DirectorSchedulerDeps = { ...defaultDeps, ...overrides }
  let woken = 0

  while (woken < MAX_DIRECTORS_PER_TICK && !deps.isShuttingDown()) {
    const claim = await deps.claimDue(deps.now())

    if (!claim) break
    woken += 1
    try {
      await wakeOne(claim, deps)
    } catch (error) {
      logError('mexerica.berga.director_wake_failed', error, { team_id: claim.doc.teamId })
      await release({ teamId: claim.doc.teamId, userId: claim.doc.userId }, claim.leaseId, {
        nextWakeAt: new Date(deps.now().getTime() + claim.doc.settings.intervalMinutes * MINUTE),
        lastSkipReason: 'error',
      }).catch(() => null)
    }
  }

  return woken
}

let inFlight: Promise<number> | null = null

/** One pass per scheduler tick; never two at once in this process. */
export function tickDirectors(): Promise<number> {
  if (!config.mexericaBergaAutopilot.directorEnabled || inFlight) return Promise.resolve(0)
  inFlight = wakeDueDirectors().finally(() => {
    inFlight = null
  })

  return inFlight
}

export const setupDirectorScheduler = setupDirector
