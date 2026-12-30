import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { getSessionBypass } from '@/lib/agent/auto-mode/store'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { writeRunAnomaly } from '@/lib/agent/trigger-anomaly-write'
import { agentTriggers, triggerConfigRevisionFilter } from '@/lib/agent/trigger-db'
import { scheduledAnomalyId } from '@/lib/agent/trigger-run-anomalies'
import { listOwnLocalRuntimes } from '@/lib/claude-code-preview/local-runtime-catalog'
import { AppError } from '@/lib/errors'

import { anyAccountBlocked } from '../account-standing'
import { isPrivateDestination, liveOwnerReadsAlone } from '../scheduled-gate/reads/destination'

import type { AgentConversation, AgentCredentialAccess } from '@/lib/agent/db'
import type { AgentTrigger } from '@/lib/agent/trigger-db'

export type RoutineConnection = { runtimeId: string; accountKey?: string; at: Date }
export type RecoveryAccount = { runtimeId: string; accountKey: string }
export type RoutineReconnect = {
  id: string
  revision: number
  runtimeId: string
  accountKey?: string
  at: Date
  choice?: 'run' | 'wait'
  dispatchAfter?: Date
  dispatchUntil?: Date
  started?: true
}

export const reconnectDeps = {
  runtimes: listOwnLocalRuntimes,
  blocked: anyAccountBlocked,
  bypass: getSessionBypass,
}

/** The initial rollout is for private schedules on the owner's own Claude Code, asking before actions. */
export function reconnectTarget(trigger: AgentTrigger, target: AgentConversation) {
  const { runtimeId } = target
  const ref = runtimeId && parseLocalRuntimeId(runtimeId)

  return config.mexericaGateReads.routineReconnect &&
    trigger._id &&
    trigger.enabled &&
    trigger.triggerType === 'cron' &&
    !trigger.personalReads &&
    !trigger.precheck &&
    !trigger.scheduledGate &&
    !trigger.itemJobs &&
    (!trigger.expiresAt || trigger.expiresAt > new Date()) &&
    target.sessionId === trigger.targetSessionId &&
    isPrivateDestination(target, trigger.userId, trigger.teamId) &&
    target.agentRuntime === 'claude-code' &&
    ref &&
    ref.provider === 'claude-code' &&
    ref.userId === target.userId
    ? runtimeId
    : undefined
}

export async function routineConnection(target: AgentConversation, runtimeId: string) {
  if (!target.teamId || (await reconnectDeps.blocked([target.userId]))) return undefined
  if (!(await liveOwnerReadsAlone(target.userId, target.teamId, target.sessionId))) return undefined
  if (await reconnectDeps.bypass(target.sessionId, target.userId)) return undefined
  const instance = (await reconnectDeps.runtimes(target.teamId, target.userId)).find(
    ({ id }) => id === runtimeId,
  )?.local

  if (
    instance?.ownerUserId !== target.userId ||
    !instance.online ||
    instance.shared ||
    instance.box ||
    instance.probeError ||
    instance.signInEnded
  )
    return undefined

  return instance
}

/** With All switched off and no selections, the runner has no connector credentials. */
export function emptyRoutineCredentials(access?: AgentCredentialAccess) {
  return Boolean(
    access &&
    access.allCredentials === false &&
    access.allDevices === false &&
    !Object.values(access).some((value) => Array.isArray(value) && value.length > 0),
  )
}

export function internalRoutineAccount(target: AgentConversation) {
  // Only standalone conversations pass liveOwnerReadsAlone, so these are their effective credentials.
  return (
    !target.parentSessionId &&
    !target.mexericaGmailGrant &&
    emptyRoutineCredentials(target.credentialAccess)
  )
}

export async function assertRecoveryAccount(
  recovery: RecoveryAccount,
  target?: AgentConversation | null,
) {
  const connection =
    target?.runtimeId === recovery.runtimeId && internalRoutineAccount(target)
      ? await routineConnection(target, recovery.runtimeId)
      : undefined

  if (connection?.signedIn !== true || connection.accountKey !== recovery.accountKey)
    throw new AppError(
      409,
      'routine_reconnect_closed',
      'This routine decision is no longer available.',
    )
}

const triggerFence = (trigger: AgentTrigger) => ({
  _id: trigger._id,
  userId: trigger.userId,
  teamId: trigger.teamId,
  targetSessionId: trigger.targetSessionId,
  enabled: true,
  ...triggerConfigRevisionFilter(trigger.configRevision ?? 0),
})

/** Called by the cron worker, before the conversation accepts or starts a turn. */
export async function holdSignedOutRoutine(
  trigger: AgentTrigger,
  target: AgentConversation,
  dueAt: Date,
): Promise<boolean> {
  const entryId = scheduledAnomalyId(dueAt)
  const missed = { id: entryId, reason: 'account-disconnected' }
  const runtimeId = reconnectTarget(trigger, target)

  // Even a worker that stopped before acknowledging the job must leave the missed slot alone.
  if (trigger.runAnomalies?.some(({ id, reason }) => id === missed.id && reason === missed.reason))
    return true
  if (!runtimeId) return false
  const local = await routineConnection(target, runtimeId)
  const triggers = agentTriggers()
  const fence = triggerFence(trigger)

  if (local?.signedIn !== false) {
    // A newer scheduled dispatch supersedes an older offer even if its outcome is uncertain.
    const observed = await triggers.updateOne(
      {
        ...fence,
        'routineConnection.at': { $not: { $gte: dueAt } },
        runAnomalies: { $not: { $elemMatch: missed } },
      },
      [
        {
          $set: {
            routineConnection: {
              runtimeId,
              at: dueAt,
              accountKey: local?.accountKey
                ? { $literal: local.accountKey }
                : {
                    $cond: [
                      { $eq: ['$routineConnection.runtimeId', runtimeId] },
                      '$routineConnection.accountKey',
                      '$$REMOVE',
                    ],
                  },
            },
            // Discard a superseded, unanswered offer as part of recording this newer dispatch.
            // Keep a settled choice for the revision, including when the account changes later.
            routineReconnect: {
              $cond: [
                {
                  $and: [
                    { $lte: ['$routineReconnect.at', dueAt] },
                    { $eq: [{ $ifNull: ['$routineReconnect.choice', null] }, null] },
                  ],
                },
                '$$REMOVE',
                '$routineReconnect',
              ],
            },
          },
        },
      ],
    )

    if (observed.matchedCount) return false

    return Boolean(
      await triggers.findOne(
        { ...fence, runAnomalies: { $elemMatch: missed } },
        { projection: { _id: 1 } },
      ),
    )
  }
  const revision = trigger.configRevision ?? 0
  const current = await writeRunAnomaly(
    triggers,
    {
      ...fence,
      'routineConnection.at': { $not: { $gte: dueAt } },
      lastRunAt: { $not: { $gte: dueAt } },
      runAnomalies: {
        $not: {
          $elemMatch: { id: entryId, reason: { $in: ['cut-off-after-tools', 'timed-out'] } },
        },
      },
    },
    {
      id: entryId,
      kind: 'scheduled',
      at: dueAt,
      firedAt: new Date(),
      reason: 'account-disconnected',
    },
    dueAt,
  )

  if (!current) return true
  await triggers.updateOne(
    {
      ...fence,
      'routineReconnect.revision': { $ne: revision },
      'routineConnection.at': { $not: { $gte: dueAt } },
    },
    [
      {
        $set: {
          routineReconnect: {
            id: randomUUID(),
            revision,
            runtimeId,
            at: dueAt,
            accountKey: {
              $cond: [
                { $eq: ['$routineConnection.runtimeId', runtimeId] },
                '$routineConnection.accountKey',
                '$$REMOVE',
              ],
            },
          },
        },
      },
    ],
  )
  await triggers.updateOne(
    {
      ...fence,
      'routineReconnect.revision': revision,
      'routineReconnect.runtimeId': runtimeId,
      'routineReconnect.choice': { $exists: false },
      'routineConnection.at': { $not: { $gte: dueAt } },
    },
    { $max: { 'routineReconnect.at': dueAt } },
  )

  return true
}

export function pendingReconnect(trigger: AgentTrigger, target: AgentConversation) {
  const hold = trigger.routineReconnect

  return hold &&
    hold.runtimeId === reconnectTarget(trigger, target) &&
    hold.revision === (trigger.configRevision ?? 0) &&
    !(trigger.routineConnection && trigger.routineConnection.at >= hold.at) &&
    !(trigger.lastRunAt && trigger.lastRunAt >= hold.at)
    ? hold
    : undefined
}

export const reconnectFence = (trigger: AgentTrigger, hold: RoutineReconnect) => ({
  ...triggerFence(trigger),
  'routineReconnect.id': hold.id,
  'routineReconnect.at': hold.at,
  'routineConnection.at': { $not: { $gte: hold.at } },
  lastRunAt: { $not: { $gte: hold.at } },
})
