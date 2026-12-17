// Mexerica (MEP-902): zero-token HTTP SHA-256 precheck orchestration for cron triggers.
import { randomUUID } from 'node:crypto'

import { agentTriggers, triggerConfigRevisionFilter } from '@/lib/agent/trigger-db'
import { resolveExecutionAuthorization } from '@/lib/agent/trigger-executor-authorization'
import { logEvent } from '@/lib/observability'

import { countingTriggerFailures } from './trigger-auto-pause'
import { fetchPrecheckHash, sanitizePrecheckError } from './trigger-precheck-http'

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

export type TriggerPrecheckStatus = 'changed' | 'unchanged' | 'error'

export type TriggerPrecheckLease = {
  token: string
  hash: string
  expiresAt: Date
}

export type TriggerPrecheckState = {
  lastHash?: string
  lastCheckedAt: Date
  lastStatus: TriggerPrecheckStatus
  lastError?: string
  /** Internal in-flight reservation preventing duplicate concurrent fires. */
  inFlight?: TriggerPrecheckLease
}

export type CronPrecheckDeps = PrecheckFetchDeps & {
  triggers?: Pick<Collection<AgentTrigger>, 'updateOne'>
  authorize?: (trigger: AgentTrigger) => Promise<unknown>
  leaseMs?: number
  now?: () => Date
}

export type PrecheckEvaluation =
  | { status: 'changed'; hash: string }
  | { status: 'unchanged'; hash: string }
  | { status: 'skipped'; hash: string }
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

function precheckRevisionFilter(revision: number) {
  return revision === 0
    ? { $or: [{ precheckRevision: 0 }, { precheckRevision: { $exists: false } }] }
    : { precheckRevision: revision }
}

function buildClaimFilter(trigger: AgentTrigger, now: Date) {
  const configRevision = trigger.configRevision ?? 0
  const precheckRevision = trigger.precheckRevision ?? 0
  const previousHash = trigger.precheckState?.lastHash

  return {
    _id: trigger._id,
    enabled: true,
    $and: [
      triggerConfigRevisionFilter(configRevision),
      precheckRevisionFilter(precheckRevision),
      { $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }] },
      previousHash === undefined
        ? { 'precheckState.lastHash': { $exists: false } }
        : { 'precheckState.lastHash': previousHash },
      {
        $or: [
          { 'precheckState.inFlight': { $exists: false } },
          { 'precheckState.inFlight.expiresAt': { $lte: now } },
        ],
      },
    ],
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
  const filter = {
    _id: trigger._id,
    enabled: true,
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
  leaseMs: number
  dispatch: (onAccepted: () => Promise<void>) => Promise<unknown>
}

async function claimAndDispatchPrecheck(input: ClaimDispatchInput): Promise<PrecheckEvaluation> {
  const { triggers, trigger, hash, now, leaseMs, dispatch } = input
  const precheckRevision = trigger.precheckRevision ?? 0
  const leaseToken = randomUUID()
  const leaseExpiresAt = new Date(now.getTime() + leaseMs)
  const claim = await triggers.updateOne(buildClaimFilter(trigger, now), {
    $set: {
      lastFiredAt: now,
      'precheckState.inFlight': {
        token: leaseToken,
        hash,
        expiresAt: leaseExpiresAt,
      },
    },
  })

  if (claim.matchedCount === 0) {
    return { status: 'skipped', hash }
  }

  const accepted = { value: false }

  try {
    await dispatch(async () => {
      accepted.value = true
      const committed = await triggers.updateOne(
        {
          _id: trigger._id,
          ...precheckRevisionFilter(precheckRevision),
          'precheckState.inFlight.token': leaseToken,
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
          },
        },
      )

      if (committed.matchedCount === 0) {
        logEvent('warn', 'agent.trigger.precheck_commit_skipped', {
          trigger_id: trigger._id?.toHexString(),
          team_id: trigger.teamId,
        })
      }
    })
  } catch (error) {
    if (!accepted.value) {
      await triggers
        .updateOne(
          { _id: trigger._id, 'precheckState.inFlight.token': leaseToken },
          { $unset: { 'precheckState.inFlight': '' } },
        )
        .catch(() => null)
    }
    throw error
  }

  return { status: 'changed', hash }
}

/**
 * Verifies execution authorization before any outbound precheck GET, evaluates
 * the HTTP SHA-256, and atomically reserves the change under `precheckState.inFlight`
 * (checked against `enabled`, `expiresAt`, `configRevision`, and expected `lastHash`)
 * before invoking `dispatch`. Commits `lastHash` only after `onAccepted`, and releases
 * the lease on early failure so a detected change is never swallowed.
 */
export async function runCronTriggerPrecheck(
  trigger: AgentTrigger,
  dispatch: (onAccepted: () => Promise<void>) => Promise<unknown>,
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
    leaseMs: deps?.leaseMs ?? PRECHECK_LEASE_MS,
    dispatch,
  })
}

/** Scheduler entrypoint: guards a cron fire with its precheck and failure counter. */
export async function dispatchCronWithPrecheck(
  trigger: AgentTrigger,
  fire: () => Promise<{ run: Promise<unknown> }>,
  deps?: CronPrecheckDeps,
): Promise<PrecheckEvaluation> {
  if (!trigger._id) throw new Error('dispatchCronWithPrecheck requires a trigger id')
  const triggerId = trigger._id.toHexString()

  return await runCronTriggerPrecheck(
    trigger,
    async (onAccepted) => {
      await countingTriggerFailures(triggerId, async () => {
        const { run } = await fire()

        await onAccepted()
        await run
      })
    },
    deps,
  )
}
