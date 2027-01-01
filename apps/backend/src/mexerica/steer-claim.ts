// "Send now" on a waiting message: it is reserved for the steer (steer-claim-store)
// and settled by how the runtime answered.

import { randomUUID } from 'node:crypto'

import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { removePendingUserMessage } from '@/lib/agent/pending-messages'
import { runnableQueue } from '@/lib/agent/pending-queue'
import { steeringMessageId } from '@/lib/claude-code-preview/steering-receipt'
import { AppError } from '@/lib/errors'
import { computerWaitPinned } from '@/mexerica/computer-wait/rules'
import { ownQueued } from '@/routes/agent/routes-conversation-queue'

import { claimsSavedHelp } from './skyberga/saved-help'
import { claimQueued, releaseClaim, retireClaim } from './steer-claim-store'

import type { PendingUserMessage } from '@/lib/agent/pending-messages'

/** A review has a model of its own, and the words of a saved request's help are not the person's. */
const needsOwnTurn = (item: PendingUserMessage) =>
  [item.metadata, parseMessageMetadata(item.chat?.message?.metadata)].some(
    (metadata) => metadata?.modelHint?.required || claimsSavedHelp(metadata),
  )

const waitsForTurn = () =>
  new AppError(409, 'runtime_steering_unavailable', 'This message waits for a turn of its own.')

const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i

/**
 * The sender's own waiting message, reserved for one steer. The steer carries
 * the message's own id when the runtime can take it, so a later delivery of
 * the same message is recognised as it. `retire` after the runtime took it
 * (or, if the reservation went stale and back, takes it off the queue again);
 * `release` only when the runtime refused it; after any other failure the
 * reservation waits for the queue's sweep, which reads the transcript.
 */
export async function reserveForSteer(
  conversation: { userId: string; sessionId: string },
  userId: string,
  queuedId: string,
  groupId: string,
  token?: string | null,
) {
  const { userId: owner, sessionId } = conversation
  const waiting = await ownQueued(conversation, userId, queuedId, token)

  if (needsOwnTurn(waiting)) throw waitsForTurn()

  // Only a send made in the app joins a running turn; what came in any other way (a live call,
  // MCP) waits for a turn of its own.
  // Mexerica (MEP-796): a send held for its computer runs on its own turn, gated by its record.
  if (
    waiting.computerWait ||
    !(await runnableQueue(owner, sessionId)).some((item) => item.id === waiting.id)
  )
    throw computerWaitPinned()
  if (waiting.source !== 'app')
    throw new AppError(
      409,
      'runtime_steering_unavailable',
      'This message runs after the current turn',
    )
  const messageId = UUID.test(waiting.id) && !groupId ? waiting.id : steeringMessageId(groupId)
  const holder = randomUUID()
  const message = await claimQueued(owner, sessionId, waiting.id, holder, messageId)

  if (message && needsOwnTurn(message)) {
    await releaseClaim(owner, sessionId, message.id, holder)
    throw waitsForTurn()
  }
  if (!message) throw new AppError(404, 'not_found', 'This message is no longer waiting')

  return {
    message,
    messageId,
    release: () => releaseClaim(owner, sessionId, message.id, holder),
    retire: async () =>
      (await retireClaim(owner, sessionId, message.id, holder)) ||
      (await removePendingUserMessage(owner, sessionId, message.id)),
  }
}
