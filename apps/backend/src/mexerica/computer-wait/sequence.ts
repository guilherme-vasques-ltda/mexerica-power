// MEP-796: one durable order per session queue, shared by every replica. Each queued app send
// and each held send takes the next number from MongoDB; the queue inserts by it, so a held
// send that Redis or a restarted replica lost goes back exactly where it was admitted.
import { isLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { db } from '@/lib/db'

import type { ClientSession } from 'mongodb'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

type SessionSequence = { _id: string; seq: number; teamId?: string; updatedAt: Date }

export const sequences = () => db().collection<SessionSequence>('mexerica_session_queue_sequences')

/** The next position in this session's queue. Never reused, never smaller than an earlier one. */
export async function nextQueueSequence(
  ownerUserId: string,
  sessionId: string,
  teamId?: string,
  session?: ClientSession,
): Promise<number> {
  const counter = await sequences().findOneAndUpdate(
    { _id: `${ownerUserId}:${sessionId}` },
    {
      $inc: { seq: 1 },
      $set: { updatedAt: new Date() },
      ...(teamId ? { $setOnInsert: { teamId } } : {}),
    },
    { session, upsert: true, returnDocument: 'after' },
  )

  if (typeof counter?.seq !== 'number') throw new Error('Could not order this queued message')

  return counter.seq
}

type Conversation = { userId: string; sessionId: string; teamId?: string; runtimeId?: string }

/** Only a conversation on a computer can hold sends for it, so only it keeps a durable order. */
export const keepsDurableOrder = (conversation: Conversation | null | undefined) =>
  isLocalRuntimeId(conversation?.runtimeId)

/** The message with its durable place when its conversation keeps one; as it was otherwise. */
export async function inDurableOrder(
  item: PendingUserMessage,
  conversation: Conversation,
): Promise<PendingUserMessage> {
  if (!keepsDurableOrder(conversation)) return item
  const { userId, sessionId, teamId } = conversation

  return { ...item, queueSequence: await nextQueueSequence(userId, sessionId, teamId) }
}
