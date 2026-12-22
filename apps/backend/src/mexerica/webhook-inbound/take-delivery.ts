// Takes a signed delivery once, also when the server that took it before stopped halfway (MEP-1701).
import { logEvent } from '@/lib/observability'
import { getConversationBySessionId } from '@/lib/agent/db'
import { agentMessages } from '@/lib/agent/db/shared'
import { readPendingUserMessages } from '@/lib/agent/pending-queue'
import { fireMessageId } from '@/lib/agent/trigger-executor'
import { unwrapHeldDelivery } from '@/lib/agent/trigger-held-claim'
import { enqueueHeldFlush } from '@/lib/agent/trigger-scheduler'

import {
  WEBHOOK_LEASE_MS,
  acceptWebhookDelivery,
  normalizeDeliveryId,
  openWebhookDelivery,
} from './replay-store'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { OpenWebhookDelivery } from './replay-store'
import type { WebhookSource } from './types'

export type TakenDelivery =
  /** Without a delivery, its sender signs nothing a repeat could be told by. */
  | { state: 'taken'; delivery?: OpenWebhookDelivery }
  | { state: 'duplicate' }
  | { state: 'wait'; retryAfterSeconds: number; reason: string }

/** The same for every try of one delivery, so its message is delivered once. */
export const webhookFireId = ({ _id }: Pick<OpenWebhookDelivery, '_id'>) =>
  `webhook:${_id.toHexString()}`

export async function takeWebhookDelivery(
  trigger: AgentTrigger,
  source: WebhookSource,
  replayKey: string | undefined,
): Promise<TakenDelivery> {
  if (!replayKey || !normalizeDeliveryId(replayKey)) return { state: 'taken' }
  const triggerId = String(trigger._id)
  const opened = await openWebhookDelivery({ triggerId, deliveryId: replayKey, source })

  if (opened.state === 'duplicate') return opened
  // Never acknowledged: if the server handling it stops, only this sender's retry has it.
  if (opened.state === 'busy')
    return {
      state: 'wait',
      retryAfterSeconds: opened.retryAfterSeconds,
      reason: 'delivery_in_progress',
    }
  const { delivery } = opened

  if (opened.state === 'claimed') return { state: 'taken', delivery }
  const found = await interruptedDelivery(trigger, webhookFireId(delivery))

  logEvent('info', 'webhook.interrupted_retry', { trigger_id: triggerId, found })
  if (found === 'lost') return { state: 'taken', delivery }
  if (found === 'unknown')
    return {
      state: 'wait',
      retryAfterSeconds: WEBHOOK_LEASE_MS / 1000,
      reason: 'conversation_queue_unavailable',
    }
  await acceptWebhookDelivery(delivery)

  return { state: 'duplicate' }
}

/** Whether the Bot already has it, or will; 'unknown' when the queue cannot be read. */
async function interruptedDelivery(
  trigger: AgentTrigger,
  fireId: string,
): Promise<'accepted' | 'lost' | 'unknown'> {
  const triggerId = String(trigger._id)

  if (trigger.heldDeliveries?.some((raw) => unwrapHeldDelivery(raw).meta?.fireId === fireId))
    // It may have stopped before scheduling the fire. A flush that comes early waits by itself.
    return (await enqueueHeldFlush(triggerId, 0)) ? 'accepted' : 'unknown'
  const sessionId = trigger.targetSessionId

  if (!sessionId) return 'lost'
  const messageId = fireMessageId(triggerId, fireId)
  const target = await getConversationBySessionId(sessionId)
  const queued = target ? await readPendingUserMessages(target.userId, sessionId) : []

  if (queued === null) return 'unknown'
  if (queued.some((message) => message.id === messageId)) return 'accepted'
  // Read after the queue: a message leaves the queue for the conversation, never the other way.
  const stored = await agentMessages().findOne({ sessionId, messageId }, { projection: { _id: 1 } })

  return stored ? 'accepted' : 'lost'
}
