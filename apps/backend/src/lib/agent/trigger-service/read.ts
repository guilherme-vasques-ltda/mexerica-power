// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { nextCronRuns } from '@/lib/cron'
import { logError, logEvent } from '@/lib/observability'
import { canCopyAutomation } from '@/mexerica/automation-copy/policy'
import { BERGA_SOURCE } from '@/mexerica/berga/marker'
import { noteFollowUpEnded } from '@/mexerica/follow-up-end'
import { quoteCapability } from '@/mexerica/item-jobs/quote-target'
import { readableNewsDestinations } from '@/mexerica/news-only/delivery-view'
import { routineEmailAvailable } from '@/mexerica/routine-notices/availability'

import { getConversationBySessionId } from '../db'
import { readsConversation } from '../db/access'
import { agentConversations } from '../db/shared'
import { assertTeamMember, assertTriggerAccess, canManageTrigger } from '../trigger-access'
import { agentTriggers, triggerConfigRevisionFilter } from '../trigger-db'
import { writeTrigger } from '../trigger-history'
import { unscheduleCronTrigger } from '../trigger-scheduler'

import { releaseComposioInstance } from './composio-instance'
import { triggerListFilter } from './list-filter'
import { triggerScheduleDescription } from './schedule-description'
import { findManagedTrigger, parseTriggerId, serializeTrigger } from './shared'

import type { TriggerActor, TriggerActorContext } from '../trigger-access'
import type { SerializedTrigger } from './shared'

export async function listTriggers(
  scope: Pick<TriggerActorContext, 'userId' | 'teamId' | 'agentCaller'>,
  targetSessionId?: string,
) {
  if (scope.teamId) await assertTeamMember(scope)
  if (scope.teamId && targetSessionId) {
    const conversation = await getConversationBySessionId(targetSessionId)

    if (conversation?.teamId !== scope.teamId || !readsConversation(conversation, scope.userId)) {
      return []
    }
  }
  const rows = await agentTriggers()
    .find(triggerListFilter(scope, targetSessionId))
    .sort({ createdAt: -1 })
    .toArray()
  const berga =
    !targetSessionId && scope.teamId && rows.some((row) => row.targetSessionId)
      ? await agentConversations().findOne(
          { teamId: scope.teamId, userId: scope.userId, 'metadata.source': BERGA_SOURCE },
          { projection: { sessionId: 1 } },
        )
      : null

  const destinations = scope.agentCaller
    ? undefined
    : await readableNewsDestinations(rows, scope.userId, scope.teamId)

  return rows.map((trigger) => {
    const owns = canManageTrigger(trigger, scope.userId)

    return {
      ...serializeTrigger(trigger, {
        exposePrecheckUrl: owns,
        exposeReadsGate: trigger.userId === scope.userId,
        readableNewsDestinations: destinations,
      }),
      ...(berga && trigger.targetSessionId === berga.sessionId
        ? { targetBerga: true as const }
        : {}),
      scheduleDescription: triggerScheduleDescription(trigger),
      canManage: owns,
      canDelete: owns,
      ...(owns ? { canRunNow: true as const } : {}),
      nextRunAt:
        trigger.enabled && trigger.triggerType === 'cron' && trigger.cronExpression
          ? (nextCronRuns(trigger.cronExpression, 1, trigger.timeZone)[0] ?? null)
          : null,
    }
  })
}

export async function getTrigger(
  triggerId: string,
  actor: TriggerActor,
): Promise<
  SerializedTrigger & {
    canManage: boolean
    canCopy?: true
    canRunNow?: true
    timeoutEditable?: false
    quoteEditable?: true
    completionNoticeOffered?: true
  }
> {
  const trigger = await findManagedTrigger(parseTriggerId(triggerId))

  await assertTriggerAccess(trigger, actor, 'read')
  const userId = typeof actor === 'string' ? actor : actor.userId
  const canManage = canManageTrigger(trigger, userId)
  const target =
    canManage && trigger.targetSessionId
      ? await getConversationBySessionId(trigger.targetSessionId)
      : undefined

  return {
    // The secret is shown on create and rotate only; a read would put it in every transcript.
    ...serializeTrigger(trigger, {
      exposeReadsGate: trigger.userId === userId,
      readableNewsDestinations:
        typeof actor !== 'string' && !actor.agentCaller
          ? await readableNewsDestinations([trigger], userId, trigger.teamId)
          : undefined,
    }),
    // As in the list, so a card shows its switch only to whoever may flip it.
    canManage,
    ...(canManage && canCopyAutomation(trigger) ? { canCopy: true as const } : {}),
    ...(await quoteCapability(trigger, actor)),
    ...(canManage &&
    trigger.triggerType === 'cron' &&
    (routineEmailAvailable() || trigger.completionEmail) &&
    typeof actor !== 'string' &&
    !actor.agentCaller
      ? { completionNoticeOffered: true as const }
      : {}),
    // Mexerica (MEP-1780): tells the apps this server runs one press once, paused or not.
    ...(canManage ? { canRunNow: true as const } : {}),
    ...(!target || target.kind === 'channel' ? { timeoutEditable: false as const } : {}),
  }
}

/**
 * Expiry sweep: disable enabled triggers whose expiresAt has passed and pull
 * their cron schedules. Idempotent; invoked hourly by the trigger scheduler.
 */
export async function expireTriggers(now = new Date()): Promise<number> {
  const expired = await agentTriggers()
    .find({ enabled: true, expiresAt: { $lte: now } })
    .toArray()

  for (const trigger of expired) {
    if (!trigger._id) continue
    const triggerId = trigger._id.toString()

    const paused = await writeTrigger(
      {
        before: trigger,
        after: { ...trigger, enabled: false },
        by: { actorId: 'system', via: 'expiry' },
        reason: 'It expired',
      },
      async (session) =>
        (
          await agentTriggers().updateOne(
            {
              _id: trigger._id,
              enabled: true,
              ...triggerConfigRevisionFilter(trigger.configRevision ?? 0),
            },
            { $set: { enabled: false, updatedAt: now }, $inc: { configRevision: 1 } },
            { session },
          )
        ).modifiedCount > 0,
    )

    if (paused && trigger.composio) await releaseComposioInstance(trigger.composio, trigger._id)
    if (paused) await noteFollowUpEnded(trigger)
    if (trigger.triggerType === 'cron') {
      await unscheduleCronTrigger(triggerId).catch((err: unknown) => {
        logError('agent.trigger.expiry_unschedule_failed', err, { trigger_id: triggerId })
      })
    }
    logEvent('info', 'agent.trigger.expired', {
      trigger_id: triggerId,
      trigger_name: trigger.name,
      source: trigger.source ?? 'user',
    })
  }

  return expired.length
}
