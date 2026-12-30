// Mexerica (MEP-902): zero-token HTTP SHA-256 precheck orchestration for cron triggers.
import { randomUUID } from 'node:crypto'

import { agentTriggers } from '@/lib/agent/trigger-db'
import { resolveExecutionAuthorization } from '@/lib/agent/trigger-executor-authorization'
import { logEvent } from '@/lib/observability'

import { countingTriggerFailures } from './trigger-auto-pause'
import { buildClaimPlan, precheckRevisionFilter } from './trigger-precheck-claim'
import { planPageWatch } from './trigger-page-watch'
import { fetchPrecheckHash, sanitizePrecheckError } from './trigger-precheck-http'

import type { PageWatchBudget } from './trigger-page-watch'
import type { PrecheckFetchDeps, TriggerPrecheck } from './trigger-precheck-http'
import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { Collection } from 'mongodb'

export { parseTriggerPrecheck } from './trigger-precheck-config'
export {
  PRECHECK_MAX_BODY_BYTES,
  PRECHECK_MAX_URL_LENGTH,
  PRECHECK_TIMEOUT_MS,
  fetchPrecheckHash,
  precheckUrlReason,
  redactPrecheckForHistory,
  sanitizePrecheckError,
} from './trigger-precheck-http'
export type {
  PrecheckFetchDeps,
  TriggerPrecheck,
  TriggerPrecheckHistory,
} from './trigger-precheck-http'

export const PRECHECK_LEASE_MS = 60_000
export type TriggerPrecheckStatus = 'changed' | 'unchanged' | 'error' | 'baseline' | 'limited'
export type TriggerPrecheckLease = {
  token: string
  hash: string
  /** Reused when another worker reclaims an expired lease for the same hash. */
  deliveryKey: string
  expiresAt: Date
}
export type TriggerPrecheckState = {
  lastHash?: string
  lastCheckedAt: Date
  lastStatus: TriggerPrecheckStatus
  lastError?: string
  /** Internal in-flight reservation preventing duplicate concurrent fires. */
  inFlight?: TriggerPrecheckLease
  pageWatchBudget?: PageWatchBudget
}
export type CronPrecheckDeps = PrecheckFetchDeps & {
  triggers?: Pick<Collection<AgentTrigger>, 'updateOne'>
  authorize?: (trigger: AgentTrigger) => Promise<unknown>
  now?: () => Date
}
export type PrecheckEvaluation =
  | { status: 'changed'; hash: string }
  | { status: 'unchanged'; hash: string }
  | { status: 'skipped' | 'baseline' | 'limited'; hash: string }
  | { status: 'error'; error: string }

/** Runs the HTTP precheck and compares its SHA-256 digest against `lastHash`. */
export async function evaluateTriggerPrecheck(
  precheck: TriggerPrecheck,
  lastHash: string | undefined,
  deps?: PrecheckFetchDeps,
): Promise<PrecheckEvaluation> {
  try {
    const hash = await fetchPrecheckHash(precheck.url, deps)

    return lastHash && hash === lastHash
      ? { status: 'unchanged', hash }
      : { status: 'changed', hash }
  } catch (error) {
    return { status: 'error', error: sanitizePrecheckError(error) }
  }
}

async function recordPassivePrecheckOutcome(
  triggers: Pick<Collection<AgentTrigger>, 'updateOne'>,
  trigger: AgentTrigger,
  triggerId: string,
  outcome: { status: 'unchanged'; hash: string } | { status: 'error'; error: string },
  now: Date,
): Promise<void> {
  const precheckRevision = trigger.precheckRevision ?? 0
  const lastHash = trigger.precheckState?.lastHash
  const filter = {
    _id: trigger._id,
    enabled: true,
    ...(trigger.precheck?.watchPage
      ? { 'precheckState.lastHash': lastHash ?? { $exists: false } }
      : {}),
    $and: [
      precheckRevisionFilter(precheckRevision),
      { $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }] },
    ],
  }

  if (outcome.status === 'unchanged') {
    await triggers.updateOne(filter, {
      $set: {
        lastFiredAt: now,
        'precheckState.lastCheckedAt': now,
        'precheckState.lastStatus': 'unchanged',
      },
      $unset: { 'precheckState.lastError': '' },
    })

    return
  }

  await triggers.updateOne(filter, {
    $set: {
      lastFiredAt: now,
      'precheckState.lastCheckedAt': now,
      'precheckState.lastStatus': 'error',
      'precheckState.lastError': outcome.error,
    },
  })
  logEvent('warn', 'agent.trigger.precheck_error', {
    trigger_id: triggerId,
    team_id: trigger.teamId,
  })
}

type ClaimDispatchInput = {
  triggers: Pick<Collection<AgentTrigger>, 'updateOne'>
  trigger: AgentTrigger
  hash: string
  now: Date
  dispatch: (onAccepted: () => Promise<void>, deliveryKey: string) => Promise<unknown>
}

async function claimAndDispatchPrecheck(input: ClaimDispatchInput): Promise<PrecheckEvaluation> {
  const { triggers, trigger, hash, now, dispatch } = input
  const precheckRevision = trigger.precheckRevision ?? 0
  const leaseToken = randomUUID()
  const leaseExpiresAt = new Date(now.getTime() + PRECHECK_LEASE_MS)
  const { deliveryKey, filter, reclaimingSameHash } = buildClaimPlan(trigger, hash, now)
  const watch = planPageWatch(trigger, now, reclaimingSameHash)
  const guarded = { ...filter, ...watch?.budgetGuard }

  if (watch?.status === 'baseline' || watch?.status === 'limited') {
    const recorded = await triggers.updateOne(guarded, {
      $set: {
        lastFiredAt: now,
        'precheckState.lastCheckedAt': now,
        'precheckState.lastStatus': watch.status,
        ...(watch.status === 'baseline' ? { 'precheckState.lastHash': hash } : {}),
      },
      $unset: { 'precheckState.lastError': '' },
    })

    return { status: recorded.matchedCount ? watch.status : 'skipped', hash }
  }
  const claim = await triggers.updateOne(guarded, {
    $set: {
      lastFiredAt: now,
      'precheckState.inFlight': { token: leaseToken, hash, deliveryKey, expiresAt: leaseExpiresAt },
      ...(watch?.budget ? { 'precheckState.pageWatchBudget': watch.budget } : {}),
    },
  })

  if (claim.matchedCount === 0) return { status: 'skipped', hash }

  const accepted = { value: false }

  try {
    await dispatch(async () => {
      accepted.value = true
      const committed = await triggers.updateOne(
        {
          _id: trigger._id,
          ...precheckRevisionFilter(precheckRevision),
          'precheckState.inFlight.deliveryKey': deliveryKey,
          'precheckState.inFlight.hash': hash,
        },
        {
          $set: {
            'precheckState.lastHash': hash,
            'precheckState.lastCheckedAt': now,
            'precheckState.lastStatus': 'changed',
          },
          $unset: { 'precheckState.lastError': '', 'precheckState.inFlight': '' },
        },
      )

      if (committed.matchedCount === 0) {
        logEvent('info', 'agent.trigger.precheck_commit_skipped', {
          trigger_id: trigger._id?.toHexString(),
          team_id: trigger.teamId,
        })
      }
    }, deliveryKey)
  } catch (error) {
    if (!accepted.value) {
      await triggers
        .updateOne(
          { _id: trigger._id, 'precheckState.inFlight.token': leaseToken },
          { $set: { 'precheckState.inFlight.expiresAt': new Date(0) } },
        )
        .catch(() => null)
    }
    throw error
  }

  return { status: 'changed', hash }
}

/** Verifies auth before GET, reserves change with stable `deliveryKey`, commits `lastHash` on accept. */
export async function runCronTriggerPrecheck(
  trigger: AgentTrigger,
  dispatch: (onAccepted: () => Promise<void>, deliveryKey: string) => Promise<unknown>,
  deps?: CronPrecheckDeps,
): Promise<PrecheckEvaluation> {
  if (!trigger._id || !trigger.precheck) {
    throw new Error('runCronTriggerPrecheck requires a trigger id and precheck config')
  }
  const authorize = deps?.authorize ?? resolveExecutionAuthorization

  await authorize(trigger)

  const triggers = deps?.triggers ?? agentTriggers()
  const outcome = await evaluateTriggerPrecheck(
    trigger.precheck,
    trigger.precheckState?.lastHash,
    deps,
  )
  const now = (deps?.now ?? (() => new Date()))()

  if (outcome.status === 'unchanged' || outcome.status === 'error') {
    await recordPassivePrecheckOutcome(triggers, trigger, trigger._id.toHexString(), outcome, now)

    return outcome
  }

  return await claimAndDispatchPrecheck({
    triggers,
    trigger,
    hash: outcome.hash,
    now,
    dispatch,
  })
}

/** Scheduler entrypoint: guards a cron fire with its precheck and failure counter. */
export async function dispatchCronWithPrecheck(
  trigger: AgentTrigger,
  fire: (deliveryKey: string) => Promise<{ run: Promise<unknown> }>,
): Promise<PrecheckEvaluation> {
  if (!trigger._id) throw new Error('dispatchCronWithPrecheck requires a trigger id')
  const triggerId = trigger._id.toHexString()

  return await runCronTriggerPrecheck(trigger, async (onAccepted, deliveryKey) => {
    await countingTriggerFailures(triggerId, async () => {
      const { run } = await fire(deliveryKey)

      await onAccepted()
      await run
    })
  })
}
