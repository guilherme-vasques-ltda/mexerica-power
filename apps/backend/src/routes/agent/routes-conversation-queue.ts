// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { publicMessageMetadata } from '@/lib/agent/public-message-metadata'

import { setTimeout as delay } from 'node:timers/promises'

import { z } from 'zod'

import { getReadableConversation } from '@/lib/agent/db'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { isLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { TRANSCRIPT_SOURCES, usageHeld } from '@/lib/agent/pending-message-types'
import { removePendingUserMessage } from '@/lib/agent/pending-messages'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { reorderPendingUserMessages } from '@/lib/agent/pending-reorder'
import { activeRunForSession } from '@/lib/agent/run-admission'
import { computerWaitEnded, sessionReleased } from '@/lib/agent/session-released'
import { requestQueueToken, sentBy } from '@/mexerica/queue-sender'
import { AppError } from '@/lib/errors'
import { cancelHeldWait, findCancelableWait } from '@/mexerica/computer-wait/promotion-guards'
import { recoverableComputerWaits } from '@/mexerica/computer-wait/queries'
import { computerWaitPinned, crossesComputerWait } from '@/mexerica/computer-wait/rules'
import { computerWaits } from '@/mexerica/computer-wait/store'
import { eraseCancelledVoiceRequest } from '@/mexerica/voice/relay/call-requests'

import { parseWithSchema } from './api-route'
import { agent } from './router'
import { readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'

import type { AgentConversation } from '@/lib/agent/db'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

async function readableConversation(c: Context<{ Variables: AuthVariables }>) {
  const userId = c.get('userId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const conversation = await getReadableConversation(c.req.param('sessionId') ?? '', userId, teamId)

  if (!conversation) throw new AppError(404, 'not_found', 'Conversation not found')

  return { userId, conversation }
}

const inTranscript = (message: PendingUserMessage) =>
  (TRANSCRIPT_SOURCES as readonly string[]).includes(message.source)

export async function queued(conversation: { userId: string; sessionId: string }) {
  return (await listPendingUserMessages(conversation.userId, conversation.sessionId)).filter(
    inTranscript,
  )
}

/** Mexerica (MEP-796): this person's held sends that did not run and can become a draft. */
async function computerWaitRecovery(
  conversation: { teamId?: string; sessionId: string },
  userId: string,
) {
  if (!conversation.teamId) return []
  const waits = await recoverableComputerWaits({
    teamId: conversation.teamId,
    sessionId: conversation.sessionId,
    actorUserId: userId,
  }).catch((): [] => [])

  return waits.map((wait) => ({
    waitId: wait._id,
    messageId: wait.messageId,
    status: wait.status,
    ...(wait.terminalReason === 'delivery_uncertain' ? { deliveryUncertain: true } : {}),
    text: wait.item?.renderedText ?? '',
    ...(wait.runtimeLabel ? { runtimeLabel: wait.runtimeLabel } : {}),
    expiresAt: wait.expiresAt.toISOString(),
    ...(wait.terminalAt ? { endedAt: wait.terminalAt.toISOString() } : {}),
  }))
}

agent.get('/conversations/:sessionId/queue', async (c) => {
  const { userId, conversation } = await readableConversation(c)
  const owner = conversation.userId
  const queue = await listPendingUserMessages(conversation.userId, conversation.sessionId)
  const held = usageHeld(queue[0])
  const canReply = await canReplyIn(conversation, userId)
  const ids = queue.flatMap((message) => message.computerWait?.waitId ?? [])
  const activeWaits =
    ids.length > 0
      ? await computerWaits()
          .find(
            {
              _id: { $in: ids },
              teamId: conversation.teamId,
              sessionId: conversation.sessionId,
              status: { $in: ['waiting', 'dispatching'] },
            },
            { projection: { actorUserId: 1, status: 1, 'item.renderedText': 1 } },
          )
          .toArray()
      : []
  const active = new Map(activeWaits.map((wait) => [wait._id, wait]))
  const byPerson = requestQueueToken(c) === undefined
  const recovery = canReply && byPerson ? await computerWaitRecovery(conversation, userId) : []

  if (recovery.length > 0 || active.size > 0) c.header('Cache-Control', 'no-store')

  return c.json({
    ...(held ? { held } : {}),
    // Apart from `held`, which an app without this reads as a usage limit whatever its reason.
    ...(queue[0]?.memoryHold ? { memoryHeld: true } : {}),
    messages: queue.filter(inTranscript).flatMap((message) => {
      const senderUserId = message.actorUserId ?? owner
      const wait = message.computerWait && active.get(message.computerWait.waitId)

      if (message.computerWait && !wait) return []
      const mine = wait
        ? wait.actorUserId === userId
        : message.source === 'app' && senderUserId === userId

      return [
        {
          id: message.id,
          source: message.source,
          senderUserId,
          mine,
          text: wait && mine && canReply ? (wait.item?.renderedText ?? '') : message.renderedText,
          receivedAt: message.receivedAt,
          ...(message.metadata ? { metadata: publicMessageMetadata(message.metadata) } : {}),
          ...(message.chat ? { streamId: message.chat.streamId } : {}),
          ...(wait && message.computerWait
            ? { computerWait: { ...message.computerWait, sending: wait.status === 'dispatching' } }
            : {}),
          // Mexerica (MEP-796): held in its short grace for an offline computer; may wait 24h.
          ...(!message.computerWait && message.offlineSince
            ? { offlineSince: message.offlineSince }
            : {}),
        },
      ]
    }),
    ...(recovery.length > 0 ? { computerWaitRecovery: recovery } : {}),
    ...(recovery.length > 0 || active.size > 0 ? { serverNow: new Date().toISOString() } : {}),
  })
})

export async function ownQueued(
  conversation: { userId: string; sessionId: string },
  userId: string,
  messageId: string,
  token?: string | null,
) {
  const message = (await queued(conversation)).find((entry) => entry.id === messageId)

  if (!message) throw new AppError(404, 'not_found', 'This message is no longer waiting')
  if (!sentBy(message, conversation.userId, userId, token))
    throw new AppError(403, 'not_sender', 'Only the person who sent a message can take it back')

  return message
}

/** Takes the sender's own waiting message off the queue, so nothing else can run it. */
export async function takeOwnQueued(
  conversation: { userId: string; sessionId: string; teamId?: string; runtimeId?: string },
  userId: string,
  messageId: string,
  token?: string | null,
) {
  const message = await ownQueued(conversation, userId, messageId, token)

  // Mexerica (MEP-796): a held send is cancelled on its record first, so nothing can still start it.
  if (message.computerWait && !(await cancelHeldWait(message.computerWait.waitId, userId))) {
    // Lost to promotion_conflict right before abandonPromotion reverted Redis -> ordinary entry.
    for (let attempt = 0; attempt < 10; attempt++) {
      await delay(20)
      const latest = await ownQueued(conversation, userId, messageId, token)

      if (!latest.computerWait) {
        const took = await removePendingUserMessage(
          conversation.userId,
          conversation.sessionId,
          messageId,
        )

        if (!took) throw new AppError(404, 'not_found', 'This message is no longer waiting')

        return latest
      }
    }
    throw new AppError(404, 'not_found', 'This message is no longer waiting')
  }
  const removed = await removePendingUserMessage(
    conversation.userId,
    conversation.sessionId,
    messageId,
    message.computerWait?.waitId,
  )

  if (
    message.source === 'app' &&
    !message.computerWait &&
    isLocalRuntimeId(conversation.runtimeId)
  ) {
    const cancelledPromoted = await cancelQueuedComputerWait(
      conversation as AgentConversation,
      userId,
      messageId,
    )

    if (!removed && !cancelledPromoted)
      throw new AppError(404, 'not_found', 'This message is no longer waiting')

    return cancelledPromoted ? { ...message, renderedText: '', chat: undefined } : message
  }
  if (!removed && !message.computerWait)
    throw new AppError(404, 'not_found', 'This message is no longer waiting')

  return message
}

export async function cancelQueuedComputerWait(
  conversation: AgentConversation,
  userId: string,
  messageId: string,
) {
  const wait = await findCancelableWait(
    conversation.teamId,
    conversation.sessionId,
    userId,
    messageId,
  )

  if (!wait) return false
  if (!(await canReplyIn(conversation, userId)))
    throw new AppError(403, 'conversation_read_only', 'You can only view this conversation')
  if (!(await cancelHeldWait(wait._id, userId, Boolean(wait.promotionPending)))) return false
  const removed = await removePendingUserMessage(
    conversation.userId,
    conversation.sessionId,
    messageId,
    wait._id,
  )

  if (!removed && wait.promoted) {
    // Promotion commits Mongo before stamping Redis; drop an un-stamped copy if cancel landed first.
    await removePendingUserMessage(conversation.userId, conversation.sessionId, messageId)
  }
  computerWaitEnded(conversation.userId, conversation.sessionId)
  await eraseCancelledVoiceRequest(userId, conversation.sessionId, messageId, wait.item?.metadata)

  return true
}

agent.delete('/conversations/:sessionId/queue/:messageId', async (c) => {
  const { userId, conversation } = await readableConversation(c)
  const messageId = c.req.param('messageId')

  const cancelled = await cancelQueuedComputerWait(conversation, userId, messageId)
  const message = cancelled ? undefined : await takeOwnQueued(conversation, userId, messageId)

  if (!message) return c.json({ ok: true, text: '' })

  sessionReleased(conversation.userId, conversation.sessionId, false)
  await eraseCancelledVoiceRequest(userId, conversation.sessionId, messageId, message.metadata)

  return c.json({
    ok: true,
    text: message.renderedText,
    ...(message.chat ? { message: message.chat.message } : {}),
  })
})

const queueOrder = z.object({
  ids: z
    .array(z.string().min(1))
    .min(1)
    .max(100)
    .refine((ids) => new Set(ids).size === ids.length, 'ids must not repeat'),
})

agent.put('/conversations/:sessionId/queue/order', async (c) => {
  const { userId, conversation } = await readableConversation(c)
  const { ids } = parseWithSchema(queueOrder, await c.req.json().catch(() => null), 'invalid_body')
  const list = await queued(conversation)
  const waiting = new Map(list.map((message) => [message.id, message]))
  const messages = ids.map((id) => waiting.get(id))

  if (!messages.every((message) => message !== undefined))
    throw new AppError(404, 'not_found', 'This message is no longer waiting')
  if (!messages.every((message) => sentBy(message, conversation.userId, userId)))
    throw new AppError(403, 'not_sender', 'Only the person who sent a message can move it')
  // Mexerica (MEP-796): a held send keeps its place, and nothing moves past it.
  const places = list.flatMap((message, index) => (ids.includes(message.id) ? [index] : []))

  if (crossesComputerWait(list, places)) throw computerWaitPinned()
  // A queued send stays listed while its turn runs; that one has started.
  const running = await activeRunForSession(conversation.userId, conversation.sessionId)

  if (running && messages.some((message) => message.chat?.streamId === running.streamId))
    throw new AppError(409, 'started', 'This message has already started')
  if (!(await reorderPendingUserMessages(conversation.userId, conversation.sessionId, ids)))
    throw new AppError(404, 'not_found', 'This message is no longer waiting')
  sessionReleased(conversation.userId, conversation.sessionId, false)

  return c.json({ ok: true })
})
