// Mexerica (MEP-713): an automation whose fires keep failing pauses itself.
// Five failures in a row, of any cause, pause it, record when and why, and
// tell its owner once. It sits beside the origin's pause for lasting failures.
import { ObjectId } from 'mongodb'

import { agentTriggers } from '@/lib/agent/trigger-db'
import { pauseTrigger } from '@/lib/agent/trigger-executor-authorization'
import { logEvent } from '@/lib/observability'
import { notifyNudge } from '@/lib/push/notify-entry'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { Collection } from 'mongodb'

import { isAccountDisabled } from './account-standing'
import { accountLanguage, fillTemplate, pushTemplate } from './push-copy'
import { AUTO_PAUSE_AFTER_FAILURES } from './trigger-guard'

export type TriggerFailureDeps = {
  triggers: Pick<Collection<AgentTrigger>, 'findOne' | 'findOneAndUpdate' | 'updateOne'>
  pause: (trigger: AgentTrigger, reason: string, now: Date) => Promise<boolean>
  notify: typeof notifyNudge
  language: (userId: string) => Promise<string>
  now: () => Date
}

const defaultDeps = (): TriggerFailureDeps => {
  const triggers = agentTriggers()

  return {
    triggers,
    pause: (trigger, reason, now) => pauseTrigger(trigger, reason, now, triggers, 'failed_runs'),
    notify: notifyNudge,
    language: accountLanguage,
    now: () => new Date(),
  }
}

/** Why the Trigger paused, worded as the origin's pause: the lasting cause when known. */
const pauseReason = (cause?: string) =>
  cause
    ? `Paused after ${AUTO_PAUSE_AFTER_FAILURES} runs in a row failed. ${cause} Then turn the Trigger back on.`
    : `Paused after ${AUTO_PAUSE_AFTER_FAILURES} runs in a row failed. Check the last runs, then turn the Trigger back on.`

/**
 * One fire of an enabled Trigger failed. The fifth in a row pauses it, records
 * when and why, and tells its owner once; a paused Trigger counts no more.
 */
export async function recordTriggerFailure(
  triggerId: string,
  deps: TriggerFailureDeps = defaultDeps(),
  /** The lasting cause of this failure, in plain words, when there is one. */
  cause?: string,
): Promise<void> {
  if (!ObjectId.isValid(triggerId)) return
  const live = { _id: new ObjectId(triggerId), enabled: true }
  const now = deps.now()
  const before = await deps.triggers.findOne(live, {
    projection: { failingSince: 1, lastRunAt: 1 },
  })

  if (!before) return
  // A run that ran since this streak began ends it: the next failure starts a new one.
  const fresh = !before.failingSince || (before.lastRunAt && before.lastRunAt > before.failingSince)
  const trigger = await deps.triggers.findOneAndUpdate(
    live,
    fresh
      ? { $set: { consecutiveFailures: 1, failingSince: now } }
      : { $inc: { consecutiveFailures: 1 } },
    { returnDocument: 'after' },
  )

  if (!trigger || (trigger.consecutiveFailures ?? 0) < AUTO_PAUSE_AFTER_FAILURES) return

  const reason = pauseReason(cause)

  if (!(await deps.pause(trigger, reason, now))) return
  // Turning it on meanwhile erased this reason, so a late mark never lands on a later choice.
  await deps.triggers.updateOne(
    { _id: trigger._id, enabled: false, executionAuthorizationError: reason },
    { $set: { autoPausedAt: now, autoPauseReason: reason } },
  )
  logEvent('warn', 'agent.trigger.auto_paused', { trigger_id: triggerId, team_id: trigger.teamId })
  if (!trigger.targetSessionId || !trigger.teamId) return
  const language = await deps.language(trigger.userId)

  deps.notify([trigger.userId], {
    kind: 'routine',
    sessionId: trigger.targetSessionId,
    teamId: trigger.teamId,
    title: pushTemplate(language, 'triggerPausedTitle'),
    body: fillTemplate(pushTemplate(language, 'triggerPausedBody'), {
      name: trigger.name,
      count: AUTO_PAUSE_AFTER_FAILURES,
      reason: cause ?? '',
    }).replace(/\s{2,}/g, ' '),
  })
}

/** Errors whose fire the failed turn already counted, so the scheduler does not count it again. */
const counted = new WeakSet<object>()

/** Runs one scheduled fire; a fire that throws counts as a failure and still fails. */
export async function countingTriggerFailures<T>(
  triggerId: string,
  fire: () => Promise<T>,
  deps?: TriggerFailureDeps,
): Promise<T> {
  try {
    return await fire()
  } catch (error) {
    if (!isAccountDisabled(error) && !(error instanceof Object && counted.has(error)))
      await recordTriggerFailures([triggerId], undefined, deps)
    throw error
  }
}

/** Counts a failure for every Trigger fire among `triggerIds`; never throws. */
export async function recordTriggerFailures(
  triggerIds: readonly (string | undefined)[],
  cause?: string,
  deps?: TriggerFailureDeps,
  /** The turn's error, remembered so the scheduler that sees it next counts nothing more. */
  error?: unknown,
): Promise<void> {
  if (error instanceof Object) counted.add(error)
  for (const triggerId of new Set(triggerIds)) {
    if (!triggerId) continue
    await recordTriggerFailure(triggerId, deps, cause).catch(() => undefined)
  }
}
