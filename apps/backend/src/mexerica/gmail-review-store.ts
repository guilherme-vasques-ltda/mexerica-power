// One document per Gmail review (MEP-805). The message text lives here only while
// the proposal is pending; every way out of pending removes it. Leaving pending is
// one conditional write, so of any number of racing decisions on any number of
// servers exactly one wins, and nothing ever moves a review back to pending.
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import type { GMAIL_SEND_KIND, MailContent } from './approval-edit'
import type { ReviewSnapshot } from './gmail-review-snapshot'
import type { Collection } from 'mongodb'

export const GMAIL_REVIEWS = 'mexerica_gmail_reviews'

export type ReviewStatus =
  | 'pending'
  | 'executing'
  | 'sent'
  | 'rejected'
  | 'stale'
  | 'expired'
  | 'failed_before_send'
  | 'unknown'

export type ReviewScope = { teamId: string; ownerId: string; sessionId: string }

/** The verified conversation token that proposed the message; never the bearer itself. */
export type OriginBinding = {
  sub: string
  own: string
  sid: string
  tid: string
  hum: boolean
  jti: string
  iat: number
  exp: number
  ori: string
}

export type GmailReview = ReviewScope & {
  _id: string
  kind: typeof GMAIL_SEND_KIND
  requestId: string
  /** Fingerprint of the creation request, to tell a replay from a reused id. */
  requestHash: string
  status: ReviewStatus
  revision: string
  proposalDigest: string
  /** The account and tool state the proposal was checked against, with no message text. */
  snapshot: ReviewSnapshot
  snapshotHash: string
  origin: OriginBinding
  /** The verified sender address. */
  from: string
  /** The account selection the agent asked for, checked again on approval. */
  selection: string | null
  /** Only while pending. */
  content?: MailContent
  createdAt: Date
  expiresAt: Date
  /** The receipt goes then, by TTL. */
  purgeAt: Date
  decidedAt?: Date
  attemptId?: string
  finalDigest?: string
  finishedAt?: Date
  /** A fixed code; never provider text. */
  reason?: string
}

export type ClaimArgs = {
  scope: ReviewScope
  id: string
  revision: string
  proposalDigest: string
  to: 'executing' | 'rejected'
  attemptId: string
  finalDigest?: string
}

const MAJORITY = { w: 'majority' as const }
const PAGE_MAX = 50

const encodeCursor = (doc: Pick<GmailReview, 'createdAt' | '_id'>) =>
  Buffer.from(JSON.stringify([doc.createdAt.getTime(), doc._id])).toString('base64url')

function decodeCursor(cursor: string): { createdAt: Date; id: string } | null {
  try {
    const value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as unknown

    if (
      Array.isArray(value) &&
      value.length === 2 &&
      Number.isSafeInteger(value[0]) &&
      typeof value[1] === 'string'
    ) {
      return { createdAt: new Date(value[0] as number), id: value[1] }
    }
  } catch {
    // An unreadable cursor reads as the end of the list.
  }

  return null
}

const isDuplicateKey = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000

const scopeFilter = ({ teamId, ownerId, sessionId }: ReviewScope) => ({
  teamId,
  ownerId,
  sessionId,
})

export function createGmailReviewStore(collection: () => Collection<GmailReview>) {
  let indexes: Promise<unknown> | undefined

  const ensureIndexes = () => {
    indexes ??= Promise.all([
      collection().createIndex(
        { teamId: 1, ownerId: 1, sessionId: 1, requestId: 1 },
        { unique: true, name: 'mexerica_gmail_reviews_request' },
      ),
      collection().createIndex(
        { teamId: 1, ownerId: 1, sessionId: 1, status: 1, createdAt: 1, _id: 1 },
        { name: 'mexerica_gmail_reviews_scope' },
      ),
      collection().createIndex(
        { status: 1, expiresAt: 1 },
        { name: 'mexerica_gmail_reviews_sweep' },
      ),
      collection().createIndex(
        { purgeAt: 1 },
        { expireAfterSeconds: 0, name: 'mexerica_gmail_reviews_purge' },
      ),
    ]).catch((error: unknown) => {
      indexes = undefined
      throw error
    })

    return indexes
  }

  return {
    ensureIndexes,

    /** Inserts a proposal; the same request again returns the first, a different one under its id is refused. */
    async create(review: GmailReview): Promise<{ replayed: boolean; review: GmailReview }> {
      await ensureIndexes()
      try {
        await collection().insertOne(review, { writeConcern: MAJORITY })

        return { replayed: false, review }
      } catch (error) {
        if (!isDuplicateKey(error)) throw error
      }
      const existing = await collection().findOne({
        ...scopeFilter(review),
        requestId: review.requestId,
      })

      if (!existing || existing.requestHash !== review.requestHash) {
        throw new AppError(
          409,
          'request_id_reused',
          'This request id was already used for another message. Make a new request.',
        )
      }

      return { replayed: true, review: existing }
    },

    /** The proposal made under this request id in this scope, if any. */
    findRequest: (scope: ReviewScope, requestId: string) =>
      collection().findOne({ ...scopeFilter(scope), requestId }),

    get: (scope: ReviewScope, id: string) =>
      collection().findOne({ _id: id, ...scopeFilter(scope) }),

    async listPending(scope: ReviewScope, page: { limit: number; cursor?: string }) {
      const after = page.cursor === undefined ? undefined : decodeCursor(page.cursor)

      if (after === null) return { items: [], nextCursor: null }
      const limit = Math.min(Math.max(page.limit, 1), PAGE_MAX)
      const items = await collection()
        .find({
          ...scopeFilter(scope),
          status: 'pending',
          expiresAt: { $gt: new Date() },
          ...(after && {
            $or: [
              { createdAt: { $gt: after.createdAt } },
              { createdAt: after.createdAt, _id: { $gt: after.id } },
            ],
          }),
        })
        .sort({ createdAt: 1, _id: 1 })
        .limit(limit + 1)
        .toArray()
      const more = items.length > limit
      const shown = items.slice(0, limit)

      return { items: shown, nextCursor: more ? encodeCursor(shown.at(-1)!) : null }
    },

    /** Recent outcomes, newest first, with no message text. */
    listReceipts: (scope: ReviewScope, limit: number) =>
      collection()
        .find({ ...scopeFilter(scope), status: { $ne: 'pending' } }, { projection: { content: 0 } })
        .sort({ createdAt: -1, _id: -1 })
        .limit(Math.min(Math.max(limit, 1), PAGE_MAX))
        .toArray(),

    /**
     * Moves a pending review out of pending, once: by the database clock its deadline
     * must still be ahead. Returns the review as it was, or null when this claim lost.
     */
    claim: (args: ClaimArgs) =>
      collection().findOneAndUpdate(
        {
          _id: args.id,
          ...scopeFilter(args.scope),
          kind: 'gmail.send.v1',
          revision: args.revision,
          proposalDigest: args.proposalDigest,
          status: 'pending',
          $expr: { $gt: ['$expiresAt', '$$NOW'] },
        },
        {
          $set: {
            status: args.to,
            attemptId: args.attemptId,
            ...(args.finalDigest ? { finalDigest: args.finalDigest } : {}),
            ...(args.to === 'rejected' ? { reason: 'rejected' } : {}),
          },
          $unset: { content: '' },
          $currentDate: {
            decidedAt: true,
            ...(args.to === 'rejected' ? { finishedAt: true } : {}),
          },
        },
        { returnDocument: 'before', writeConcern: MAJORITY },
      ),

    /** Records the outcome of the attempt that won, if it still holds the review. */
    async finish(args: {
      id: string
      attemptId: string
      status: Exclude<ReviewStatus, 'pending' | 'executing'>
      reason?: string
    }): Promise<boolean> {
      const result = await collection().updateOne(
        { _id: args.id, attemptId: args.attemptId, status: 'executing' },
        {
          $set: { status: args.status, reason: args.reason ?? args.status },
          $currentDate: { finishedAt: true },
        },
        { writeConcern: MAJORITY },
      )

      return result.modifiedCount === 1
    },

    /** Pending reviews past their deadline become expired and lose their text. */
    async expirePending(): Promise<number> {
      const result = await collection().updateMany(
        { status: 'pending', $expr: { $lte: ['$expiresAt', '$$NOW'] } },
        {
          $set: { status: 'expired', reason: 'expired' },
          $unset: { content: '' },
          $currentDate: { finishedAt: true },
        },
        { writeConcern: MAJORITY },
      )

      return result.modifiedCount
    },

    /** An attempt still running after `maxMs` is reported unknown. Nothing here ever sends. */
    async giveUpStuck(maxMs: number): Promise<number> {
      const result = await collection().updateMany(
        {
          status: 'executing',
          $expr: { $lte: ['$decidedAt', { $subtract: ['$$NOW', maxMs] }] },
        },
        {
          $set: { status: 'unknown', reason: 'execution_deadline' },
          $currentDate: { finishedAt: true },
        },
        { writeConcern: MAJORITY },
      )

      return result.modifiedCount
    },

    eraseTeam: (teamId: string) => collection().deleteMany({ teamId }),
    eraseAccount: (userId: string) => collection().deleteMany({ ownerId: userId }),
  }
}

export type GmailReviewStore = ReturnType<typeof createGmailReviewStore>

export const gmailReviewStore = createGmailReviewStore(() =>
  db().collection<GmailReview>('mexerica_gmail_reviews'),
)
