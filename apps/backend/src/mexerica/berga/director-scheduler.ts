// Wakes the Director of every enrolled person when their interval comes, a few per minute, from
// the same server loop as the stalled-task check. A departed member's Director turns off.
import { config } from '@/config'
import { isShuttingDown } from '@/lib/lifecycle'
import { logError } from '@/lib/observability'

import { membershipIn, teamMembers } from '../composio-departure-marks'

import { MINUTE } from './brief-policy'
import { checkDecisionWatches } from './decision/watch'
import { completeWake } from './director'
import { claimDueDirector, directorKey, directors, setupDirector } from './director-store'
import { defaultWakeDeps } from './director-wake'

import type { DirectorDoc } from './director-store'
import type { Scope } from './proposal-store'

export const MAX_DIRECTORS_PER_TICK = 4

async function release(scope: Scope, leaseId: string, patch: Record<string, unknown>) {
  await directors().updateOne(
    { ...directorKey(scope), wakeLeaseId: leaseId },
    { $set: patch, $unset: { wakeLeaseId: '' } },
  )
}

async function wakeOne(claim: { doc: DirectorDoc; leaseId: string }) {
  const scope = { teamId: claim.doc.teamId, userId: claim.doc.userId }
  const now = new Date()
  const membership = membershipIn(await teamMembers(scope.teamId), scope.userId).state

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
  await checkDecisionWatches(scope, now).catch((error: unknown) =>
    logError('mexerica.berga.decision_wake_failed', error, { team_id: scope.teamId }),
  )
  await completeWake(scope, claim, false, 'schedule', defaultWakeDeps)
}

export async function wakeDueDirectors(): Promise<number> {
  let woken = 0

  while (woken < MAX_DIRECTORS_PER_TICK && !isShuttingDown()) {
    const claim = await claimDueDirector(new Date())

    if (!claim) break
    woken += 1
    try {
      await wakeOne(claim)
    } catch (error) {
      logError('mexerica.berga.director_wake_failed', error, { team_id: claim.doc.teamId })
      await release({ teamId: claim.doc.teamId, userId: claim.doc.userId }, claim.leaseId, {
        nextWakeAt: new Date(Date.now() + claim.doc.settings.intervalMinutes * MINUTE),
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
