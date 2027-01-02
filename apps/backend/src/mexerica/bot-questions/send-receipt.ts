import { MongoServerError } from 'mongodb'

import { db, withTransaction } from '@/lib/db'

import { refundReply } from './reply-store'
import { returnQuestion } from './usage'

import type { BotPass } from './pass'
import type { ReplyDebit } from './reply-store'
import type { ClientSession } from 'mongodb'

export type SendDecision = {
  pass?: BotPass
  targetBotId?: string
  debit?: { reply: ReplyDebit } | { botId: string; at: Date }
}

type Receipt = {
  _id: string
  sessionId: string
  teamId: string
  userId: string
  send?: SendDecision & { pending: number }
}
type Owner = Pick<Receipt, 'sessionId' | 'teamId' | 'userId'>

export const QUESTION_STARTS_COLLECTION = 'mexerica_bot_question_starts'
export const questionReceipts = () => db().collection<Receipt>(QUESTION_STARTS_COLLECTION)

export const eraseQuestionStarts = (filter: { teamId: string } | { userId: string }) =>
  questionReceipts().deleteMany(filter)

// The message ID is generated from sender, destination and retry key by the thread bridge.
export const sendReceiptScope = ({ sessionId, teamId, userId }: Owner, messageId: string) => ({
  _id: `${sessionId}:send:${messageId}`,
  sessionId,
  teamId,
  userId,
})

export async function hasSendReceipt(actor: Owner, messageId: string) {
  return !!(await questionReceipts().findOne(sendReceiptScope(actor, messageId), {
    projection: { _id: 1 },
  }))
}

export async function reserveKeyedSend<T>(
  scope: ReturnType<typeof sendReceiptScope>,
  decide: (session: ClientSession) => Promise<{ send: SendDecision } | { refused: T }>,
) {
  const reserve = async () => {
    let outcome: { send: SendDecision } | { refused: T } | undefined

    await withTransaction(async (session) => {
      const stored = (await questionReceipts().findOne(scope, { session }))?.send

      if (stored) {
        if (stored.pending > 0)
          await questionReceipts().updateOne(scope, { $inc: { 'send.pending': 1 } }, { session })
        outcome = { send: stored }

        return
      }

      outcome = await decide(session)
      if ('send' in outcome)
        await questionReceipts().insertOne(
          { ...scope, send: { ...outcome.send, pending: 1 } },
          { session },
        )
    })

    if (!outcome) throw new Error('Missing decision for the thread send')

    return outcome
  }

  try {
    return await reserve()
  } catch (error) {
    // A concurrent first insert can report a duplicate instead of a retryable write conflict.
    if (!(error instanceof MongoServerError) || error.code !== 11000) throw error

    return await reserve()
  }
}

export async function finishKeyedSend(scope: ReturnType<typeof sendReceiptScope>, refund: boolean) {
  const active = { ...scope, 'send.pending': { $gt: 0 } }

  if (!refund) {
    await questionReceipts().updateOne(active, {
      $set: { 'send.pending': 0 },
      $unset: { 'send.debit': '' },
    })

    return
  }

  await withTransaction(async (session) => {
    const send = (await questionReceipts().findOne(active, { session }))?.send

    if (!send) return
    // Another attempt may already have queued the message. Only the last definite failure can refund.
    if (send.pending > 1) {
      await questionReceipts().updateOne(active, { $inc: { 'send.pending': -1 } }, { session })

      return
    }

    await questionReceipts().deleteOne(active, { session })
    if (!send.debit) return
    const { sessionId, teamId, userId } = scope

    if ('reply' in send.debit)
      await refundReply({ sessionId, teamId, userId }, send.debit.reply, session)
    else
      await returnQuestion({ sessionId: send.debit.botId, teamId, userId }, send.debit.at, session)
  })
}
