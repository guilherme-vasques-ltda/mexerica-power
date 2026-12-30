import { randomUUID } from 'node:crypto'

import { triggerConfigRevisionFilter } from '@/lib/agent/trigger-db'

import type { AgentTrigger } from '@/lib/agent/trigger-db'

export function precheckRevisionFilter(revision: number) {
  return revision === 0
    ? { $or: [{ precheckRevision: 0 }, { precheckRevision: { $exists: false } }] }
    : { precheckRevision: revision }
}

export function buildClaimPlan(trigger: AgentTrigger, hash: string, now: Date) {
  const configRevision = trigger.configRevision ?? 0
  const precheckRevision = trigger.precheckRevision ?? 0
  const previousHash = trigger.precheckState?.lastHash
  const prior = trigger.precheckState?.inFlight
  const reclaimingSameHash = Boolean(
    prior?.deliveryKey && prior.hash === hash && prior.expiresAt.getTime() <= now.getTime(),
  )
  const deliveryKey = reclaimingSameHash && prior ? prior.deliveryKey : `precheck:${randomUUID()}`
  const leaseGuard = prior
    ? {
        'precheckState.inFlight.token': prior.token,
        'precheckState.inFlight.expiresAt': { $lte: now },
        ...(reclaimingSameHash
          ? {
              'precheckState.inFlight.hash': hash,
              'precheckState.inFlight.deliveryKey': prior.deliveryKey,
            }
          : {}),
      }
    : { 'precheckState.inFlight': { $exists: false } }

  return {
    deliveryKey,
    reclaimingSameHash,
    filter: {
      _id: trigger._id,
      enabled: true,
      $and: [
        triggerConfigRevisionFilter(configRevision),
        precheckRevisionFilter(precheckRevision),
        { $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }] },
        previousHash === undefined
          ? { 'precheckState.lastHash': { $exists: false } }
          : { 'precheckState.lastHash': previousHash },
        leaseGuard,
      ],
    },
  }
}
