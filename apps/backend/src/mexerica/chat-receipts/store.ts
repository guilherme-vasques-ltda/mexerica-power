// One receipt per message an app may deliver more than once (MEP-725). An app that lost the
// answer to its send posts the same message id again, and this row decides which of the two runs.
import { createHash } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { hasPendingUserMessage } from '@/lib/agent/pending-messages'
import { AppError } from '@/lib/errors'
import { db } from '@/lib/db'

export type ReceiptScope = {
  teamId: string
  actorUserId: string
  sessionId: string
  messageId: string
  contentHash?: string
}

type Receipt = ReceiptScope & {
  _id: string
  state: 'receiving' | 'accepted'
  /** When this delivery started; a receiving row past the lease belongs to nobody. */
  at: Date
  expiresAt: Date
}

/** Longer than a send takes to be stored; a server that stopped halfway frees the message after it. */
export const RECEIVING_LEASE_MS = 2 * 60_000
const KEEP_MS = 30 * 24 * 60 * 60_000

export const chatReceipts = () => db().collection<Receipt>('mexerica_chat_receipts')

let indexed: Promise<unknown> | undefined

function ensureIndexes() {
  indexed ??= Promise.all([
    chatReceipts().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    chatReceipts().createIndex({ sessionId: 1 }),
  ]).catch((error: unknown) => {
    indexed = undefined
    throw error
  })

  return indexed
}

const receiptId = ({ teamId, actorUserId, sessionId, messageId }: ReceiptScope) =>
  createHash('sha256')
    .update(JSON.stringify(['mep725', teamId, actorUserId, sessionId, messageId]))
    .digest('hex')

/** Whether the conversation already holds this person's message, said or still in its queue. */
export async function messageStored({ sessionId, messageId, actorUserId }: ReceiptScope) {
  const said = await agentMessages().findOne(
    { sessionId, messageId, role: 'user', 'metadata.sender.id': actorUserId },
    { projection: { _id: 1 } },
  )

  if (said) return true
  const conversation = await agentConversations().findOne(
    { sessionId },
    { projection: { userId: 1 } },
  )

  return (
    conversation !== null &&
    (await hasPendingUserMessage(conversation.userId, sessionId, messageId))
  )
}

/**
 * Takes the message for this delivery. `accepted`: an earlier one arrived. `busy`: an earlier
 * one is still being received. Otherwise the caller owns it and settles it.
 */
export async function takeDelivery(scope: ReceiptScope, now = new Date()) {
  await ensureIndexes()
  const _id = receiptId(scope)
  const accept = () =>
    chatReceipts().updateOne(
      { _id },
      {
        $set: { state: 'accepted', at: now, expiresAt: new Date(now.getTime() + KEEP_MS) },
        $setOnInsert: scope,
      },
      { upsert: true },
    )
  const current = await chatReceipts().findOne({ _id })

  if (current?.contentHash && scope.contentHash && current.contentHash !== scope.contentHash)
    throw new AppError(409, 'message_id_conflict', 'This message ID was used for different content')
  if (current?.state === 'accepted') return 'accepted' as const
  if (await messageStored(scope)) {
    await accept()

    return 'accepted' as const
  }
  const expiresAt = new Date(now.getTime() + KEEP_MS)

  if (current) {
    if (now.getTime() - current.at.getTime() < RECEIVING_LEASE_MS) return 'busy' as const
    // A legacy receipt may have no hash. Only the winner of a new lease for
    // an undelivered message can bind one, never a retry of an accepted send.
    const bind = !current.contentHash && scope.contentHash ? { contentHash: scope.contentHash } : {}
    const taken = await chatReceipts().updateOne(
      { _id, state: 'receiving', at: current.at },
      { $set: { at: now, expiresAt, ...bind } },
    )

    if (taken.modifiedCount !== 1) return 'busy' as const
  } else {
    try {
      await chatReceipts().insertOne({ _id, ...scope, state: 'receiving', at: now, expiresAt })
    } catch (error) {
      if (!(error instanceof MongoServerError && error.code === 11000)) throw error

      return 'busy' as const
    }
  }

  return {
    accept,
    /** Nothing was taken: the next delivery may try at once. */
    release: () => chatReceipts().deleteOne({ _id, state: 'receiving', at: now }),
  }
}
