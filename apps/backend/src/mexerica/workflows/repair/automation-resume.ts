// Workflows (MEP-1627): turning a stopped automation back on, as its owner and by the same rules as
// the switch in the app. Which automations qualify is decided here, never by a Bot.
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db'
import { agentTriggers, liveTriggerShapeFilter } from '@/lib/agent/trigger-db'
import { updateTrigger } from '@/lib/agent/trigger-service/update'

import type { RepairAction } from './actions'
import type { RepairPreview, RepairTarget } from './types'
import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { Filter } from 'mongodb'

const LIST = 100

/**
 * An automation the server paused: the pause leaves its reason, and turning it on erases it, so one
 * its owner switched off has none. Never a Bot's draft, and never one past its end date.
 */
const stopped = (now: Date): Filter<AgentTrigger> => ({
  ...liveTriggerShapeFilter,
  enabled: false,
  lifecycle: { $ne: 'draft' },
  $and: [
    { $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }] },
    {
      $or: [
        { executionAuthorizationError: { $exists: true } },
        { autoPausedAt: { $exists: true } },
      ],
    },
  ],
})

const own = (target: RepairTarget) => ({
  _id: new ObjectId(target.id),
  userId: target.ownerUserId,
  teamId: target.teamId,
})

const previewOf = (trigger: AgentTrigger): RepairPreview => ({
  version: trigger.configRevision ?? 0,
  name: trigger.name,
  failures: trigger.consecutiveFailures ?? 0,
  stoppedAt: trigger.autoPausedAt ?? trigger.executionAuthorizationCheckedAt ?? null,
  lastGoodRunAt: trigger.lastGoodRun?.endedAt ?? null,
  reason: trigger.autoPauseReason ?? trigger.executionAuthorizationError ?? null,
})

/** The person's own stopped automations that post in a conversation of this project. */
export async function stoppedAutomations(
  scope: { teamId: string; userId: string; projectId: string },
  now: Date,
  only?: string,
): Promise<(RepairPreview & { id: string })[]> {
  if (only !== undefined && !ObjectId.isValid(only)) return []
  const found = await agentTriggers()
    .find({
      ...stopped(now),
      userId: scope.userId,
      teamId: scope.teamId,
      ...(only === undefined ? {} : { _id: new ObjectId(only) }),
    })
    .sort({ updatedAt: -1 })
    .limit(LIST)
    .toArray()
  const sessionIds = found.flatMap((trigger) => trigger.targetSessionId ?? [])

  if (sessionIds.length === 0) return []
  const inProject = new Set(
    (
      await agentConversations()
        .find(
          {
            sessionId: { $in: sessionIds },
            teamId: scope.teamId,
            userId: scope.userId,
            mexericaProjectId: scope.projectId,
            archivedAt: { $exists: false },
          },
          { projection: { sessionId: 1 } },
        )
        .toArray()
    ).map((row) => row.sessionId),
  )

  return found.flatMap((trigger) =>
    trigger._id && trigger.targetSessionId && inProject.has(trigger.targetSessionId)
      ? [{ id: trigger._id.toHexString(), ...previewOf(trigger) }]
      : [],
  )
}

export const automationResume: RepairAction = {
  async preview(target) {
    const trigger = await agentTriggers().findOne(own(target))

    if (!trigger) return { unavailable: 'gone' }
    if (trigger.enabled) return { unavailable: 'already_on' }
    if (!(await agentTriggers().findOne({ ...own(target), ...stopped(new Date()) })))
      return { unavailable: 'not_stopped' }

    return previewOf(trigger)
  },
  async read(target) {
    const trigger = await agentTriggers().findOne(own(target), {
      projection: { enabled: 1, configRevision: 1, lastRepair: 1 },
    })

    return trigger
      ? {
          at: trigger.enabled ? 'after' : 'before',
          version: trigger.configRevision ?? 0,
          attempt: trigger.lastRepair?.attempt,
        }
      : null
  },
  async execute(target, { version, ...order }, actor) {
    await updateTrigger(target.id, actor, { enabled: true }, { ...order, revision: version })
  },
  async proof(target, attempt) {
    const trigger = await agentTriggers().findOne(own(target), {
      projection: {
        enabled: 1,
        consecutiveFailures: 1,
        failingSince: 1,
        lastGoodRun: 1,
        lastRepair: 1,
      },
    })

    if (trigger?.lastRepair?.attempt !== attempt) return { result: 'stopped' }
    const since = trigger.lastRepair.at
    const good = trigger.lastGoodRun
    const failedAt =
      (trigger.consecutiveFailures ?? 0) > 0 &&
      trigger.failingSince &&
      trigger.failingSince >= since
        ? trigger.failingSince
        : undefined

    if (good && good.startedAt >= since && (!failedAt || good.endedAt > failedAt))
      return { result: 'passed', at: good.endedAt }
    if (failedAt) return { result: 'failed', at: failedAt }

    return { result: trigger.enabled ? 'pending' : 'stopped' }
  },
  async undo(target, { version, ...order }, actor, found) {
    await updateTrigger(
      target.id,
      actor,
      { enabled: false },
      {
        ...order,
        revision: version,
        stopped: { at: found?.stoppedAt ?? null, reason: found?.reason ?? null },
      },
    )
  },
}
