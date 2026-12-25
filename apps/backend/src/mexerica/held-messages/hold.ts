// Holds a webhook delivery that reads like an order planted for the Bot, before it wakes the Bot
// (MEP-1558). Checking never blocks: a check that fails lets the delivery through.
import { createHash } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { getConversationBySessionId } from '@/lib/agent/db'
import { fireMessageId, renderTriggerMessage } from '@/lib/agent/trigger-executor'
import { logError, logEvent } from '@/lib/observability'
import { notifyNudge } from '@/lib/push/notify-entry'

import { outsideCheck } from '../outside-check/wiring'
import { accountLanguage, fillTemplate, pushTemplate } from '../push-copy'

import { heldFireId, heldMessages, isDuplicateKey, takeHeldPlace } from './store'
import { shownExcerpt, suspiciousExcerpt } from './suspicion'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { WebhookDeliveryMeta } from '../webhook-inbound'
import type { HeldMessage } from './store'

export type HoldOutcome =
  { kind: 'review' } | { kind: 'retry'; reason: 'rate_limited'; retryAfterSeconds: number }

/** The message the Bot would get, with its suspicious excerpt when it has one. */
function delivered(trigger: AgentTrigger, payload: unknown, meta?: WebhookDeliveryMeta) {
  try {
    const message = renderTriggerMessage(trigger, payload, {
      runKind: 'webhook',
      ...(meta?.deliveryId ? { deliveryId: meta.deliveryId } : {}),
      ...(meta?.source ? { webhookSource: meta.source } : {}),
      ...(meta?.event ? { webhookEvent: meta.event } : {}),
    })

    return { ...message, excerpt: suspiciousExcerpt(message.text, message.outside) }
  } catch (error) {
    logError('held_message.check_failed', error, { trigger_id: String(trigger._id) })

    return undefined
  }
}

type Delivered = NonNullable<ReturnType<typeof delivered>>

/** What a model found where the detector saw nothing, for a Bot whose owner turned it on (MEP-1744). */
async function foundByModel(ownerId: string, triggerId: string, { text, outside }: Delivered) {
  const words = outside.map(([start, end]) => text.slice(start, end)).join('\n')

  const outcome = await outsideCheck().check({ ownerId, text: words, place: 'webhook', triggerId })

  return outcome === 'order' ? shownExcerpt(words) : undefined
}

/** Undefined when the delivery may wake the Bot now. */
export async function holdSuspicious(
  trigger: AgentTrigger,
  payload: unknown,
  meta?: WebhookDeliveryMeta,
  now = new Date(),
): Promise<HoldOutcome | undefined> {
  const { targetSessionId: sessionId, teamId } = trigger

  if (!config.mexericaHeldMessages || trigger.triggerType !== 'webhook') return undefined
  // Without a conversation there is no one to ask: the fire pauses the Trigger, as before.
  if (!sessionId || !teamId || !trigger._id) return undefined
  const found = delivered(trigger, payload, meta)

  if (!found || (found.excerpt === undefined && !config.mexericaOutsideCheck.enabled))
    return undefined
  const target = await getConversationBySessionId(sessionId).catch((error: unknown) => {
    // Nothing suspicious was found: a check that cannot be made never keeps it from the Bot.
    if (found.excerpt === undefined) return null
    throw error
  })

  // The fire finds the same and pauses the Trigger, as before.
  if (!target || target.teamId !== teamId || target.archivedAt) return undefined
  // A group chat may have changed hands since the Trigger was made.
  const { userId } = target
  const triggerId = trigger._id.toHexString()
  const excerpt = found.excerpt ?? (await foundByModel(userId, triggerId, found))

  if (excerpt === undefined) return undefined
  // The body counts too: a sender that repeats one id for different events loses none of them.
  const deliveryId = meta?.deliveryId ?? meta?.fireId
  const deliveryKey = deliveryId
    ? createHash('sha256')
        .update(JSON.stringify([deliveryId, payload]))
        .digest('hex')
    : undefined

  if (deliveryKey && (await heldMessages().findOne({ triggerId, deliveryKey })))
    return { kind: 'review' }
  const place = await takeHeldPlace({ triggerId, teamId, userId }, now)

  if (!place.taken) {
    logEvent('warn', 'held_message.limit_reached', { trigger_id: triggerId })

    return { kind: 'retry', reason: 'rate_limited', retryAfterSeconds: place.retryAfterSeconds }
  }
  const _id = new ObjectId()
  const row: HeldMessage = {
    _id,
    messageId: fireMessageId(triggerId, heldFireId(_id)),
    teamId,
    userId,
    sessionId,
    triggerId,
    triggerName: trigger.name,
    ...(meta?.source ? { source: meta.source } : {}),
    ...(meta?.event ? { event: meta.event } : {}),
    ...(deliveryKey ? { deliveryKey } : {}),
    text: found.text,
    spans: found.outside,
    excerpt,
    state: 'held',
    heldAt: now,
  }

  try {
    await heldMessages().insertOne(row)
  } catch (error) {
    // The same delivery arrived twice at once, and the other one is held.
    if (isDuplicateKey(error)) return { kind: 'review' }
    throw error
  }
  logEvent('info', 'held_message.held', { trigger_id: triggerId, held_id: String(row._id) })
  void tellOwner(row).catch((error: unknown) => {
    logError('held_message.notify_failed', error, { held_id: String(row._id) })
  })

  return { kind: 'review' }
}

/** A phone shows no card, so its notice says where to decide. The message itself is never in it. */
async function tellOwner({ userId, teamId, sessionId, triggerName }: HeldMessage): Promise<void> {
  const language = await accountLanguage(userId)

  notifyNudge([userId], {
    kind: 'needs_you',
    sessionId,
    teamId,
    title: pushTemplate(language, 'heldMessageTitle'),
    body: fillTemplate(pushTemplate(language, 'heldMessageBody'), { name: triggerName }),
  })
}
