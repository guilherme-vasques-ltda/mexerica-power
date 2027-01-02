// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash, randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { withRedisLogContext } from '@/lib/redis-op-log'
import { instructionsDigest } from '@/mexerica/automation-permissions/rule'
import { markGoogleRead } from '@/mexerica/chrome-extension/web-lock'
import { openDeliveryNewsRun } from '@/mexerica/news-only/runs'
import { withAskedBy } from '@/mexerica/own-request/mark'
import { enqueueCompletionNotice } from '@/mexerica/routine-notices/completed'
import { holdSignedOutRoutine, reconnectTarget } from '@/mexerica/routine-reconnect/state'
import { shouldRunScheduledTrigger } from '@/mexerica/scheduled-gate'
import { dropOutsideFire } from '@/mexerica/scheduled-gate/reads/drop'
import { withTriggerEventSpans } from '@/mexerica/trigger-event-values'
import { recordGoodRun } from '@/mexerica/trigger-good-run'

import { startQuestionChain } from '@/lib/agent/question-chain-start'
import { postChannelMessage } from './channel-chat'
import { buildTriggerRunStamp } from './conversation-trigger-run'
import { startTriggerOrConversationTurn } from './conversation-turn'
import { systemSender } from './message-metadata'
import { agentTriggers, isRetiredTriggerShape, triggerConfigRevisionFilter } from './trigger-db'
import { resolveExecutionAuthorization } from './trigger-executor-authorization'
import { renderTriggerMessage } from './trigger-executor-context'
import {
  TRIGGER_SENDER_PREFIX,
  recordDroppedFire,
  recordTriggerRan,
  runDeps,
} from './trigger-missed-runs'

import type { ConversationTriggerRunKind } from './conversation-trigger-run'
import type { AgentConversation } from './db'
import type { MessageMetadata } from './message-metadata'
import type { AgentTrigger } from './trigger-db'
import type { TriggerDelivery, TriggerFireOptions } from './trigger-executor-context'
import type { OutsideSpan } from '@/mexerica/outside-content'

export { renderTriggerMessage } from './trigger-executor-context'

export async function executeTrigger(
  trigger: AgentTrigger,
  webhookPayload: unknown,
  options: TriggerFireOptions,
): Promise<string> {
  const { sessionId, run } = await fireTrigger(trigger, webhookPayload, options)

  await run

  return sessionId
}

/**
 * Hands the fire to its bound conversation and resolves once it is accepted: started, or parked
 * behind the turn running there. `run` settles when its turn has run.
 */
export async function fireTrigger(
  trigger: AgentTrigger,
  webhookPayload: unknown,
  options: TriggerFireOptions,
): Promise<{ sessionId: string; run: Promise<unknown>; skipped?: true }> {
  if (!trigger._id) throw new Error('Cannot execute a trigger without an id')
  if (isRetiredTriggerShape(trigger)) {
    throw new Error(`Trigger ${trigger._id.toHexString()} is a retired database alert`)
  }
  const triggerId = trigger._id.toHexString()
  const { target } = await resolveExecutionAuthorization(trigger)

  // Mexerica (MEP-1660): a consented schedule never falls through to a normal Bot turn.
  if (trigger.personalReads && options.runKind === 'scheduled') {
    const slot = options.scheduledFor
    const run =
      slot && options.cronJob && options.fireId
        ? import('@/mexerica/automation-permissions/personal-run').then(
            async ({ runPrivatePersonalFire }) => {
              const outcome = await runPrivatePersonalFire(trigger, slot).catch(
                () => 'failed' as const,
              )

              if (outcome === 'failed')
                throw new AppError(
                  503,
                  'personal_read_failed',
                  'Private automation could not finish',
                )
              if (outcome === 'expired')
                await recordDroppedFire(
                  triggerId,
                  { firedAt: new Date(), dueAt: slot, scheduled: true },
                  runDeps(),
                  'late-window-expired',
                )
              if (outcome === 'read') {
                await recordTriggerRan(triggerId, runDeps(), slot)
                await recordGoodRun(triggerId, slot)
                await enqueueCompletionNotice(triggerId, target.sessionId, slot)
              }
            },
          )
        : Promise.resolve()

    return { sessionId: target.sessionId, run }
  }
  if (!(await scheduledModeStands(trigger, options))) return skippedFire(target.sessionId)

  // Mexerica (MEP-1207): zero-token gate runs only for scheduled fires, after authorization.
  const reads = options.runKind === 'scheduled' && trigger.scheduledGate?.kind === 'reads'
  const fireId = options.fireId || (reads ? randomUUID() : undefined)
  const gateOutcome = await shouldRunScheduledTrigger(trigger, options.runKind, {
    ...(reads && fireId ? { messageId: fireMessageId(triggerId, fireId) } : {}),
  })

  if (!gateOutcome.run) {
    return { sessionId: trigger.targetSessionId ?? '', run: Promise.resolve() }
  }
  const { text, outside } = renderTriggerMessage(trigger, webhookPayload, options)
  // The same stamp a new conversation is filed under. A bound session is not
  // re-stamped, so the turn itself has to carry it for usage attribution.
  const runStamp = buildTriggerRunStamp({
    triggerId,
    runKind: options.runKind,
    ...(options.fireId ? { fireId: options.fireId } : {}),
  })

  if (!(await scheduledModeStands(trigger, options))) return skippedFire(target.sessionId)

  if (
    options.runKind === 'scheduled' &&
    options.cronJob &&
    options.scheduledFor &&
    (await holdSignedOutRoutine(trigger, target, options.scheduledFor))
  )
    return skippedFire(target.sessionId)

  // Mexerica: these events come from the member's Gmail or Google Calendar.
  if (trigger.triggerType === 'composio') await markGoogleRead(target.sessionId, 'google')
  // Unbound Triggers never get here: authorization pauses them.
  const { run } = await deliverToTargetSession(trigger, target, withGateNote(text, gateOutcome), {
    outside,
    fireId,
    trigger: runStamp,
    ...(options.runKind === 'scheduled' && options.scheduledFor
      ? { scheduledFor: options.scheduledFor }
      : {}),
    ...(gateOutcome.result?.consentStamp ? { gateConsent: gateOutcome.result.consentStamp } : {}),
    ...(options.rehearsal ? { rehearsal: options.rehearsal } : {}),
    ...(options.reservedFire ? { reservedFire: options.reservedFire } : {}),
    ...(options.routineRecovery ? { routineRecovery: options.routineRecovery } : {}),
  })

  return { sessionId: target.sessionId, run }
}

const skippedFire = (sessionId: string) => ({
  sessionId,
  run: Promise.resolve(),
  skipped: true as const,
})

/** A worker holding an ordinary fire may not deliver it across the change to private execution. */
async function scheduledModeStands(trigger: AgentTrigger, options: TriggerFireOptions) {
  if (options.runKind !== 'scheduled' || !options.cronJob) return true

  return Boolean(
    await agentTriggers().findOne(
      {
        _id: trigger._id,
        targetSessionId: trigger.targetSessionId,
        personalReads: { $ne: true },
        enabled: true,
        ...triggerConfigRevisionFilter(trigger.configRevision ?? 0),
      },
      { projection: { _id: 1 } },
    ),
  )
}

/** The id of the message a fire delivers: the same fire is the same message. */
export const fireMessageId = (triggerId: string, fireId: string) =>
  createHash('sha256').update(`${triggerId}:${fireId}`).digest('hex')

/** Mexerica (MEP-1558): delivers a webhook message its owner released, already rendered. */
export async function fireHeldMessage(
  trigger: AgentTrigger,
  message: { text: string; outside: OutsideSpan[] },
  fireId: string,
  ownerId: string,
): Promise<{ run: Promise<unknown> }> {
  const { target } = await resolveExecutionAuthorization(trigger)

  // Who released it must own the very conversation it goes to.
  if (target.userId !== ownerId)
    throw new AppError(409, 'trigger_target_session_invalid', 'The conversation has another owner')

  return deliverToTargetSession(trigger, target, message.text, {
    outside: message.outside,
    fireId,
    heldMessage: true,
    trigger: buildTriggerRunStamp({
      triggerId: trigger._id!.toHexString(),
      runKind: 'webhook',
      fireId,
    }),
  })
}

/** Mexerica (MEP-1574): a reads gate that passed adds one fixed sentence it built itself. */
function withGateNote(text: string, outcome: { result?: { wakeNote?: string } }): string {
  const note = outcome.result?.wakeNote

  return note ? `${text}\n\n${note}` : text
}

/**
 * A fire is the Trigger speaking, never the owner: shown and attributed as such. Mexerica: a delivery
 * from outside is not only its owner's request; the schedule and the owner's own run are.
 */
export function triggerMetadata(
  trigger: AgentTrigger,
  runKind?: ConversationTriggerRunKind,
): MessageMetadata {
  const triggerId = trigger._id!.toHexString()
  const metadata = withAskedBy(
    systemSender(
      `${TRIGGER_SENDER_PREFIX}${triggerId}`,
      trigger.name,
      `/teams/${trigger.teamId}/triggers/${triggerId}`,
    ),
    trigger.userId,
  )

  return runKind === 'webhook' || runKind === 'event'
    ? { ...metadata, askedByOthers: true }
    : metadata
}

/** A reads fire is never parked behind a busy turn. */
export async function deliverToTargetSession(
  trigger: AgentTrigger,
  target: AgentConversation,
  text: string,
  delivery: TriggerDelivery,
): Promise<{ run: Promise<unknown> }> {
  const triggerId = trigger._id!.toHexString()
  const { sessionId } = target

  if (delivery.routineRecovery && !reconnectTarget(trigger, target))
    return { run: Promise.resolve() }
  const messageId = delivery.fireId ? fireMessageId(triggerId, delivery.fireId) : randomUUID()

  if (delivery.gateConsent && (target.kind === 'channel' || target.botTopicOf))
    return dropOutsideFire(triggerId, messageId, delivery.scheduledFor)
  const attribution = triggerMetadata(trigger, delivery.trigger.kind)
  const metadata = delivery.routineRecovery
    ? attribution
    : startQuestionChain(attribution, messageId)
  const open = () =>
    openDeliveryNewsRun(trigger, messageId, delivery.trigger.kind, delivery.scheduledFor)

  if (!delivery.gateConsent) await open()
  if (target.kind === 'channel') {
    await postChannelMessage(target, {
      id: messageId,
      text,
      metadata,
      ...(trigger.notifyMode === 'news' ? { newsOnly: true as const } : {}),
    })
    await recordTriggerRan(triggerId, runDeps(), delivery.scheduledFor)
    await recordGoodRun(triggerId)

    return { run: Promise.resolve() }
  }

  return withRedisLogContext({ session_id: sessionId, route: 'agent.resource' }, () =>
    startTriggerOrConversationTurn(
      {
        userId: target.userId,
        // resolveExecutionAuthorization paused the Trigger unless this is its team.
        teamId: target.teamId!,
        targetSessionId: sessionId,
        messageId,
        locale: target.metadata?.locale ?? 'en-US',
        trigger: delivery.trigger,
        ...(trigger.timeoutSeconds !== undefined
          ? { triggerTimeoutSeconds: trigger.timeoutSeconds }
          : {}),
        ...(delivery.scheduledFor ? { scheduledFor: delivery.scheduledFor.toISOString() } : {}),
        automationInstructions: instructionsDigest(trigger.messageTemplate),
        ...(delivery.gateConsent ? { gateConsent: delivery.gateConsent, beforeRun: open } : {}),
        ...(delivery.heldMessage ? { heldMessage: delivery.heldMessage } : {}),
        ...(delivery.reservedFire ? { reservedFire: delivery.reservedFire } : {}),
        // Alone, so nothing else that waits joins a run its owner is answering.
        ...(delivery.rehearsal ? { rehearsal: delivery.rehearsal, ownTurn: true as const } : {}),
        ...(delivery.routineRecovery
          ? { routineRecovery: delivery.routineRecovery, ownTurn: true as const }
          : {}),
      },
      target,
      text,
      'agent.resource',
      withTriggerEventSpans(metadata, delivery.outside),
    ),
  )
}
