// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash, randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { withRedisLogContext } from '@/lib/redis-op-log'
import { withAskedBy } from '@/mexerica/own-request/mark'
import { shouldRunScheduledTrigger } from '@/mexerica/scheduled-gate'
import { dropOutsideFire } from '@/mexerica/scheduled-gate/reads/drop'
import { openNewsRun } from '@/mexerica/news-only/runs'
import { withTriggerEventSpans } from '@/mexerica/trigger-event-values'
import { recordGoodRun } from '@/mexerica/trigger-good-run'

import { postChannelMessage } from './channel-chat'
import { buildTriggerRunStamp } from './conversation-trigger-run'
import { startTriggerOrConversationTurn } from './conversation-turn'
import { systemSender } from './message-metadata'
import { isRetiredTriggerShape } from './trigger-db'
import { resolveExecutionAuthorization } from './trigger-executor-authorization'
import { readReportedStatus, resolveMessageTemplate } from './trigger-executor-context'
import { TRIGGER_SENDER_PREFIX, recordTriggerRan, runDeps } from './trigger-missed-runs'

import type { ConversationTriggerRun, ConversationTriggerRunKind } from './conversation-trigger-run'
import type { AgentConversation } from './db'
import type { MessageMetadata } from './message-metadata'
import type { AgentTrigger } from './trigger-db'
import type { OutsideSpan } from '@/mexerica/outside-content'

type TriggerFireOptions = {
  /**
   * How this fire came about. Required — only the caller knows, and the run
   * list on the Trigger page exists to tell a scheduled fire apart from a
   * webhook and from someone pressing Run now. Defaulting it here would
   * mislabel runs silently.
   */
  runKind: ConversationTriggerRunKind
  deliveryId?: string
  deliveryIds?: string[]
  webhookSource?: string
  webhookEvent?: string
  /** Stable per fire (the BullMQ job id), so a redelivered fire is not delivered twice. */
  fireId?: string
  /** A scheduled fire's slot, from its scheduler, however late it arrives (MEP-781). */
  scheduledFor?: Date
  /** Mexerica (MEP-1790): the owner watches this run, so what it asks waits for them. The `permissionBasis` it runs. */
  rehearsal?: string
}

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
): Promise<{ sessionId: string; run: Promise<unknown> }> {
  if (!trigger._id) throw new Error('Cannot execute a trigger without an id')
  if (isRetiredTriggerShape(trigger)) {
    throw new Error(`Trigger ${trigger._id.toHexString()} is a retired database alert`)
  }
  const triggerId = trigger._id.toHexString()
  const { target } = await resolveExecutionAuthorization(trigger)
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
  })

  return { sessionId: target.sessionId, run }
}

/** The id of the message a fire delivers: the same fire is the same message. */
export const fireMessageId = (triggerId: string, fireId: string) =>
  createHash('sha256').update(`${triggerId}:${fireId}`).digest('hex')

/** The message a fire delivers, and where the event's values landed in it. */
export function renderTriggerMessage(
  trigger: AgentTrigger,
  webhookPayload: unknown,
  options: TriggerFireOptions,
): { text: string; outside: OutsideSpan[] } {
  const outside: OutsideSpan[] = []
  const context = templateContext(
    trigger,
    trigger._id!.toHexString(),
    webhookPayload,
    options,
    readReportedStatus(webhookPayload),
  )
  const text = resolveMessageTemplate(trigger.messageTemplate, context, outside)

  return { text, outside }
}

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
  delivery: {
    outside: OutsideSpan[]
    fireId?: string
    trigger: ConversationTriggerRun
    scheduledFor?: Date
    gateConsent?: string
    heldMessage?: true
    rehearsal?: string
  },
): Promise<{ run: Promise<unknown> }> {
  const triggerId = trigger._id!.toHexString()
  const { sessionId } = target

  const messageId = delivery.fireId ? fireMessageId(triggerId, delivery.fireId) : randomUUID()

  if (delivery.gateConsent && (target.kind === 'channel' || target.botTopicOf))
    return dropOutsideFire(triggerId, messageId, delivery.scheduledFor)
  const open = () =>
    openNewsRun(trigger, {
      id: messageId,
      at: delivery.scheduledFor ?? new Date(),
      ...(delivery.trigger.kind ? { kind: delivery.trigger.kind } : {}),
    })

  if (!delivery.gateConsent) await open()
  if (target.kind === 'channel') {
    await postChannelMessage(target, {
      id: messageId,
      text,
      metadata: triggerMetadata(trigger, delivery.trigger.kind),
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
        ...(delivery.gateConsent ? { gateConsent: delivery.gateConsent, beforeRun: open } : {}),
        ...(delivery.heldMessage ? { heldMessage: delivery.heldMessage } : {}),
        // Alone, so nothing else that waits joins a run its owner is answering.
        ...(delivery.rehearsal ? { rehearsal: delivery.rehearsal, ownTurn: true as const } : {}),
      },
      target,
      text,
      'agent.resource',
      withTriggerEventSpans(triggerMetadata(trigger, delivery.trigger.kind), delivery.outside),
    ),
  )
}

/**
 * Stable template context: `trigger.*` is always present; `payload.*` is the
 * webhook body (or undefined for cron). This way `{{payload.foo}}` resolves
 * for webhook triggers and templates don't have to special-case the source.
 */
function templateContext(
  trigger: AgentTrigger,
  triggerId: string,
  webhookPayload: unknown,
  options: TriggerFireOptions,
  reportedStatus: ReturnType<typeof readReportedStatus>,
) {
  const hasWebhookMeta = Boolean(
    options.webhookSource ??
    options.webhookEvent ??
    options.deliveryId ??
    options.deliveryIds?.length,
  )

  return {
    trigger: {
      id: triggerId,
      name: trigger.name,
      firedAt: new Date().toISOString(),
      ...(options.deliveryId ? { deliveryId: options.deliveryId } : {}),
      ...(options.deliveryIds?.length ? { deliveryIds: options.deliveryIds } : {}),
      ...(options.webhookSource ? { source: options.webhookSource } : {}),
      ...(options.webhookEvent ? { event: options.webhookEvent } : {}),
      ...(reportedStatus ? { reportedStatus } : {}),
    },
    ...(hasWebhookMeta
      ? {
          webhook: {
            ...(options.webhookSource ? { source: options.webhookSource } : {}),
            ...(options.webhookEvent ? { event: options.webhookEvent } : {}),
            ...(options.deliveryId ? { deliveryId: options.deliveryId } : {}),
            ...(options.deliveryIds?.length ? { deliveryIds: options.deliveryIds } : {}),
          },
        }
      : {}),
    ...(webhookPayload !== undefined ? { payload: webhookPayload } : {}),
  }
}
