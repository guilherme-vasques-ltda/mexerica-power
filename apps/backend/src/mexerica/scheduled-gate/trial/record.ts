import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentTriggers, triggerConfigRevisionFilter } from '@/lib/agent/trigger-db'
import { logError } from '@/lib/observability'

import { resolveMaxConcurrent } from '../concurrency'
import { withTimeout } from '../reads/failure'
import { liveReadsPort } from '../reads/reader'
import { mayReadTrialTask, trialEligible } from './access'
import { trialFinished, trialReading } from './model'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { Filter } from 'mongodb'
import type { TrialOutcome } from './model'

const TRIAL_TIMEOUT_MS = 2_000
let trialReads = 0

/** A private data check must finish before this fire begins. Time outside the budget is excluded. */
export async function recordTrialCheck(
  trigger: AgentTrigger,
  messageId: string,
  at: Date,
): Promise<void> {
  const trial = trigger.savingsTrial
  const now = new Date()

  if (
    !trial ||
    !trigger._id ||
    !trigger.teamId ||
    trial.paused ||
    !trialEligible(trigger, now) ||
    trial.revision !== (trigger.configRevision ?? 0) ||
    trialFinished(trial, now) ||
    at < trial.startedAt ||
    (trial.last && at <= trial.last.at)
  )
    return

  const current: Filter<AgentTrigger> = {
    _id: trigger._id,
    enabled: true,
    personalReads: { $ne: true },
    ...triggerConfigRevisionFilter(trial.revision),
    'savingsTrial.id': trial.id,
    'savingsTrial.last.at': trial.last?.at ?? { $exists: false },
  }

  try {
    const completed = await readForTrial(trigger, current, trigger.teamId, trial.taskId)
    const { check, last } = trialReading(
      trial,
      at,
      completed === 'access-lost' ? undefined : completed,
    )

    await agentTriggers().updateOne(
      current,
      {
        $set: {
          'savingsTrial.last': last,
          ...(completed === 'access-lost' ? { 'savingsTrial.paused': true } : {}),
        },
        $push: { 'savingsTrial.runs': { messageId, at, check } },
      },
      { timeoutMS: TRIAL_TIMEOUT_MS },
    )
  } catch (error) {
    logError('mexerica.savings_trial.check_failed', error, {
      trigger_id: trigger._id.toHexString(),
    })
  }
}

async function readForTrial(
  trigger: AgentTrigger,
  current: Filter<AgentTrigger>,
  teamId: string,
  taskId: string,
): Promise<boolean | 'access-lost' | undefined> {
  if (trialReads >= resolveMaxConcurrent(config.mexericaScheduledGate.maxConcurrent))
    return undefined
  trialReads++
  const read = async () => {
    if (!(await agentTriggers().findOne(current, { projection: { _id: 1 } }))) return undefined
    if (!(await mayReadTrialTask(trigger))) return 'access-lost' as const
    const status = await liveReadsPort.taskStatus({ userId: trigger.userId, teamId }, taskId)

    if (!(await mayReadTrialTask(trigger))) return 'access-lost' as const

    if (status === 'open') return false
    if (status === 'completed') return true

    return 'access-lost' as const
  }
  const pending = read().finally(() => {
    trialReads--
  })

  return await withTimeout(pending, TRIAL_TIMEOUT_MS).catch(() => undefined)
}

/** The ordinary turn already finished. Record its outcome without touching delivery or cost. */
export async function recordTrialOutcome(
  triggerId: string,
  messageId: string,
  outcome: TrialOutcome,
): Promise<void> {
  await agentTriggers()
    .updateOne(
      {
        _id: new ObjectId(triggerId),
        'savingsTrial.runs': { $elemMatch: { messageId, outcome: { $exists: false } } },
      },
      { $set: { 'savingsTrial.runs.$.outcome': outcome } },
      { timeoutMS: TRIAL_TIMEOUT_MS },
    )
    .catch((error: unknown) => {
      logError('mexerica.savings_trial.outcome_failed', error, { trigger_id: triggerId })
    })
}
