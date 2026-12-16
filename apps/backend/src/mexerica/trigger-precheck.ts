// Mexerica (MEP-902): zero-token HTTP SHA-256 precheck orchestration for cron triggers.
import { agentTriggers, triggerConfigRevisionFilter } from '@/lib/agent/trigger-db'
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
  sanitizePrecheckError,
} from './trigger-precheck-http'

export type { PrecheckFetchDeps, TriggerPrecheck } from './trigger-precheck-http'

export type TriggerPrecheckStatus = 'changed' | 'unchanged' | 'error'

export type TriggerPrecheckState = {
  lastHash?: string
  lastCheckedAt: Date
  lastStatus: TriggerPrecheckStatus
  lastError?: string
}

export type CronPrecheckDeps = PrecheckFetchDeps & {
  triggers?: Pick<Collection<AgentTrigger>, 'updateOne'>
  now?: () => Date
}

export type PrecheckEvaluation =
  | { status: 'changed'; hash: string }
  | { status: 'unchanged'; hash: string }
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

/**
 * Evaluates a cron Trigger's HTTP precheck and dispatches `dispatch` only when
 * the response SHA-256 changed. Persists `lastHash` via `onAccepted` only once
 * the trigger fire has been accepted, so an early dispatch error never swallows
 * a change.
 */
export async function runCronTriggerPrecheck(
  trigger: AgentTrigger,
  dispatch: (onAccepted: () => Promise<void>) => Promise<unknown>,
  deps?: CronPrecheckDeps,
): Promise<PrecheckEvaluation> {
  if (!trigger._id || !trigger.precheck) {
    throw new Error('runCronTriggerPrecheck requires a trigger id and precheck config')
  }
  const triggers = deps?.triggers ?? agentTriggers()
  const now = (deps?.now ?? (() => new Date()))()
  const revision = trigger.configRevision ?? 0
  const outcome = await evaluateTriggerPrecheck(
    trigger.precheck,
    trigger.precheckState?.lastHash,
    deps,
  )

  if (outcome.status === 'unchanged') {
    await triggers.updateOne(
      { _id: trigger._id, ...triggerConfigRevisionFilter(revision) },
      {
        $set: {
          lastFiredAt: now,
          'precheckState.lastCheckedAt': now,
          'precheckState.lastStatus': 'unchanged',
        },
        $unset: { 'precheckState.lastError': '' },
      },
    )

    return outcome
  }

  if (outcome.status === 'error') {
    await triggers.updateOne(
      { _id: trigger._id, ...triggerConfigRevisionFilter(revision) },
      {
        $set: {
          lastFiredAt: now,
          'precheckState.lastCheckedAt': now,
          'precheckState.lastStatus': 'error',
          'precheckState.lastError': outcome.error,
        },
      },
    )
    logEvent('warn', 'agent.trigger.precheck_error', {
      trigger_id: trigger._id.toHexString(),
      team_id: trigger.teamId,
    })

    return outcome
  }

  await triggers.updateOne({ _id: trigger._id }, { $set: { lastFiredAt: now } })
  await dispatch(async () => {
    await triggers.updateOne(
      { _id: trigger._id, ...triggerConfigRevisionFilter(revision) },
      {
        $set: {
          'precheckState.lastHash': outcome.hash,
          'precheckState.lastCheckedAt': now,
          'precheckState.lastStatus': 'changed',
        },
        $unset: { 'precheckState.lastError': '' },
      },
    )
  })

  return outcome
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
