// Mexerica (MEP-902): zero-token HTTP SHA-256 precheck orchestration for cron triggers.
import { randomUUID } from 'node:crypto'

import { agentTriggers, triggerConfigRevisionFilter } from '@/lib/agent/trigger-db'
import { resolveExecutionAuthorization } from '@/lib/agent/trigger-executor-authorization'
import { logEvent } from '@/lib/observability'

import {
  confirmationFor,
  confirmReading,
  interruptConfirmation,
  recordConfirmation,
} from './trigger-precheck-confirmation'
import { invalidPrecheckReading } from './trigger-precheck-json'
import { recordPassivePrecheckOutcome } from './trigger-precheck-passive'
import { fetchPrecheckHash, sanitizePrecheckError } from './trigger-precheck-http'

import type {
  Confirmation,
  ConfirmationState,
  TriggerWrites,
} from './trigger-precheck-confirmation'
import type { PrecheckFetchDeps, TriggerPrecheck } from './trigger-precheck-http'
import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { Collection } from 'mongodb'

export {
  PRECHECK_MAX_BODY_BYTES,
  PRECHECK_MAX_URL_LENGTH,
  PRECHECK_TIMEOUT_MS,
  fetchPrecheckHash,
  parseTriggerPrecheck,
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
export type TriggerPrecheckStatus = 'changed' | 'unchanged' | 'pending' | 'error'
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
  confirmation?: ConfirmationState
}
export type CronPrecheckDeps = PrecheckFetchDeps & {
  triggers?: Pick<Collection<AgentTrigger>, 'updateOne'>
  authorize?: (trigger: AgentTrigger) => Promise<unknown>
  now?: () => Date
  scheduledFor?: Date
  sourceMillis?: number
}
export type PrecheckEvaluation =
  | { status: 'changed'; hash: string }
  | { status: 'unchanged'; hash: string }
  | { status: 'pending'; hash: string }
  | { status: 'skipped'; hash?: string }
  | { status: 'error'; error: string }

/** Runs the HTTP precheck and compares its SHA-256 digest against `lastHash`. */
export async function evaluateTriggerPrecheck(
  precheck: TriggerPrecheck,
  lastHash: string | undefined,
  deps?: PrecheckFetchDeps,
): Promise<Extract<PrecheckEvaluation, { status: 'changed' | 'unchanged' | 'error' }>> {
  try {
    const hash = await fetchPrecheckHash(precheck.url, deps, precheck.confirmJsonField)

    return lastHash && hash === lastHash
      ? { status: 'unchanged', hash }
      : { status: 'changed', hash }
  } catch (error) {
    return {
      status: 'error',
      error: precheck.confirmJsonField ? invalidPrecheckReading : sanitizePrecheckError(error),
    }
  }
}

function precheckRevisionFilter(revision: number) {
  return revision === 0
    ? { $or: [{ precheckRevision: 0 }, { precheckRevision: { $exists: false } }] }
    : { precheckRevision: revision }
}

function buildClaimPlan(
  trigger: AgentTrigger,
  hash: string,
  now: Date,
  confirmation?: Confirmation,
) {
  const configRevision = trigger.configRevision ?? 0
  const precheckRevision = trigger.precheckRevision ?? 0
  const previousHash = trigger.precheckState?.lastHash
  const prior = trigger.precheckState?.inFlight
  const reclaimingSameHash = Boolean(
    prior?.deliveryKey &&
    prior.hash === hash &&
    prior.expiresAt.getTime() <= now.getTime() &&
    (!confirmation || trigger.precheckState?.confirmation?.revision === configRevision),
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
        ...(confirmation ? [confirmation.prior] : []),
      ],
    },
  }
}

type ClaimDispatchInput = {
  triggers: TriggerWrites
  confirmation?: Confirmation
  trigger: AgentTrigger
  hash: string
  now: Date
  dispatch: (onAccepted: () => Promise<void>, deliveryKey: string) => Promise<unknown>
}

async function claimAndDispatchPrecheck(input: ClaimDispatchInput): Promise<PrecheckEvaluation> {
  const { triggers, trigger, hash, now, dispatch, confirmation } = input
  const precheckRevision = trigger.precheckRevision ?? 0
  const leaseToken = randomUUID()
  const leaseExpiresAt = new Date(now.getTime() + PRECHECK_LEASE_MS)
  const { deliveryKey, filter } = buildClaimPlan(trigger, hash, now, confirmation)
  const claim = await triggers.updateOne(filter, {
    $set: {
      lastFiredAt: now,
      ...(confirmation ? { 'precheckState.confirmation': confirmation.next } : {}),
      'precheckState.inFlight': { token: leaseToken, hash, deliveryKey, expiresAt: leaseExpiresAt },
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
          $and: [
            precheckRevisionFilter(precheckRevision),
            ...(confirmation
              ? [{ enabled: true }, triggerConfigRevisionFilter(trigger.configRevision ?? 0)]
              : []),
          ],
          'precheckState.inFlight.deliveryKey': deliveryKey,
          'precheckState.inFlight.hash': hash,
        },
        {
          $set: {
            'precheckState.lastHash': hash,
            'precheckState.lastCheckedAt': now,
            'precheckState.lastStatus': 'changed',
          },
          $unset: {
            'precheckState.lastError': '',
            'precheckState.inFlight': '',
            ...(confirmation ? { 'precheckState.confirmation.candidate': '' } : {}),
          },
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
  const { precheck } = trigger

  if (!trigger._id || !precheck) {
    throw new Error('runCronTriggerPrecheck requires a trigger id and precheck config')
  }
  const clock = deps?.now ?? (() => new Date())
  const confirmation =
    precheck.confirmJsonField && deps?.scheduledFor
      ? confirmationFor(
          trigger,
          deps.scheduledFor,
          deps.sourceMillis ?? deps.scheduledFor.getTime(),
          clock(),
        )
      : undefined

  if (precheck.confirmJsonField && !confirmation) return { status: 'skipped' }

  const revision = precheckRevisionFilter(trigger.precheckRevision ?? 0)
  const collection = () => deps?.triggers ?? agentTriggers()
  const authorizeReading = async () => {
    try {
      await (deps?.authorize ?? resolveExecutionAuthorization)(trigger)
    } catch (error) {
      if (confirmation)
        await Promise.resolve()
          .then(() => interruptConfirmation(collection(), trigger, confirmation, revision))
          .catch(() => null)
      throw error
    }
  }

  await authorizeReading()
  const triggers = collection()
  const outcome = await evaluateTriggerPrecheck(precheck, trigger.precheckState?.lastHash, deps)
  const now = clock()

  if (confirmation) {
    const decision = confirmReading(trigger, outcome, confirmation)

    await authorizeReading()
    if (decision === 'skip') return { status: 'skipped' }
    if (decision === 'record')
      return recordConfirmation(triggers, trigger, outcome, confirmation, revision, now)
  }
  if (outcome.status === 'unchanged' || outcome.status === 'error') {
    await recordPassivePrecheckOutcome(
      triggers,
      trigger,
      trigger._id.toHexString(),
      outcome,
      now,
      revision,
    )

    return outcome
  }

  return await claimAndDispatchPrecheck({
    triggers,
    ...(confirmation ? { confirmation } : {}),
    trigger,
    hash: outcome.hash,
    now,
    dispatch,
  })
}
