import { randomUUID } from 'node:crypto'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { sha256Hex } from '@/mexerica/sha256-hex'

import type { BergaScope } from '../marker'

type Receipt = BergaScope & {
  _id: string
  sessionId: string
  botId: string
  decision: 'continue' | 'consult' | 'dismiss'
  reviewedHash?: string
  createdAt: Date
  done: boolean
  attempted?: true
  lease?: string
  claimedAt?: Date
}

export const digest = (data: unknown) => sha256Hex(JSON.stringify(data))
export const receipts = () => db().collection<Receipt>('mexerica_berga_specialist_receipts')
export const setupSpecialistIndexes = () =>
  receipts().createIndex({ createdAt: 1 }, { expireAfterSeconds: 30 * 86_400 })

export const selectionId = (
  scope: BergaScope,
  sessionId: string,
  messageId: string,
  text: string,
) => digest([scope.teamId, scope.userId, sessionId, messageId, text])

const LEASE_MS = 60_000

export function suggestionChanged() {
  return new AppError(
    409,
    'specialist_suggestion_changed',
    'This specialist suggestion is no longer available.',
  )
}

function matches(actual: Receipt, proposed: Receipt) {
  return (
    actual.decision === proposed.decision &&
    actual.botId === proposed.botId &&
    actual.reviewedHash === proposed.reviewedHash
  )
}

/** Two windows may continue the same offer: only the first one opens a draft. */
export async function claimOnce(receipt: Receipt) {
  const { upsertedCount } = await receipts().updateOne(
    { _id: receipt._id },
    { $setOnInsert: receipt },
    { upsert: true },
  )

  if (!upsertedCount) throw suggestionChanged()
}

export async function reserve(receipt: Receipt) {
  const insert = () =>
    receipts().findOneAndUpdate(
      { _id: receipt._id },
      { $setOnInsert: receipt },
      { upsert: true, returnDocument: 'after' },
    )
  const found = await insert()

  if (found && matches(found, receipt)) return found
  // Recover an unattempted reservation left by a worker that did not reach delivery.
  const abandoned = await receipts().deleteOne({
    _id: receipt._id,
    botId: found?.botId,
    decision: found?.decision,
    reviewedHash: found?.reviewedHash,
    done: false,
    attempted: { $ne: true },
    $or: [{ lease: { $exists: false } }, { claimedAt: { $lt: new Date(Date.now() - LEASE_MS) } }],
  })

  if (abandoned.deletedCount) {
    const reclaimed = await insert()

    if (reclaimed && matches(reclaimed, receipt)) return reclaimed
  }
  throw suggestionChanged()
}

/** `aboutToSend` marks the attempt; `notSent` takes the mark back when nothing left the server. */
export async function deliverOnce(
  receipt: Receipt,
  deliver: (aboutToSend: () => Promise<void>, notSent: () => Promise<void>) => Promise<void>,
) {
  if (receipt.done) return
  const lease = randomUUID()
  const now = new Date()
  const claimed = await receipts().updateOne(
    {
      _id: receipt._id,
      botId: receipt.botId,
      decision: receipt.decision,
      reviewedHash: receipt.reviewedHash,
      done: false,
      $or: [
        { lease: { $exists: false } },
        { claimedAt: { $lt: new Date(now.getTime() - LEASE_MS) } },
      ],
    },
    { $set: { lease, claimedAt: now } },
  )

  if (!claimed.modifiedCount)
    throw new AppError(
      409,
      'specialist_request_in_progress',
      'This request is already being opened. Try again shortly.',
    )

  try {
    await deliver(
      async () => {
        const marked = await receipts().updateOne(
          { _id: receipt._id, lease },
          { $set: { attempted: true, claimedAt: new Date() } },
        )

        if (!marked.matchedCount) throw suggestionChanged()
      },
      async () => {
        await receipts().updateOne({ _id: receipt._id, lease }, { $unset: { attempted: '' } })
      },
    )
    await receipts().updateOne(
      { _id: receipt._id, lease },
      { $set: { done: true }, $unset: { lease: '', claimedAt: '' } },
    )
  } catch (error) {
    const abandoned = await receipts().deleteOne({
      _id: receipt._id,
      lease,
      attempted: { $ne: true },
    })

    if (!abandoned.deletedCount)
      await receipts().updateOne(
        { _id: receipt._id, lease },
        { $unset: { lease: '', claimedAt: '' } },
      )
    throw error
  }
}
