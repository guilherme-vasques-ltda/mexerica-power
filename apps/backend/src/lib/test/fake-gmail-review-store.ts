// An in-memory Gmail review store with the real one's rules: one claim leaves
// pending, deadlines by the store's clock, content gone once decided. The MongoDB
// suite proves the real store keeps them under concurrency.
import { AppError } from '@/lib/errors'

import type {
  ClaimArgs,
  GmailReview,
  ReviewScope,
  ReviewStatus,
} from '@/mexerica/gmail-review-store'

const inScope = (doc: GmailReview, scope: ReviewScope) =>
  doc.teamId === scope.teamId && doc.ownerId === scope.ownerId && doc.sessionId === scope.sessionId

const outcomeAt = (doc: GmailReview) => (doc.finishedAt ?? doc.decidedAt ?? doc.createdAt).getTime()

export function memoryReviewStore(now: () => number) {
  const rows = new Map<string, GmailReview>()
  const copy = (doc: GmailReview | undefined) => (doc ? structuredClone(doc) : null)
  const state = {
    failClaim: false,
    /** Runs after a claim is written, before it answers: a slow acknowledgement. */
    afterClaim: null as null | (() => Promise<void>),
    failFinish: false,
    rows,
    forceStatus(id: string, status: ReviewStatus) {
      const doc = rows.get(id)

      if (doc) doc.status = status
    },
    async create(review: GmailReview) {
      const existing = [...rows.values()].find(
        (doc) => inScope(doc, review) && doc.requestId === review.requestId,
      )

      if (!existing) {
        rows.set(review._id, structuredClone(review))

        return { replayed: false, review }
      }
      if (existing.requestHash !== review.requestHash) {
        throw new AppError(409, 'request_id_reused', 'reused')
      }

      return { replayed: true, review: structuredClone(existing) }
    },
    async findRequest(scope: ReviewScope, requestId: string) {
      return copy(
        [...rows.values()].find((doc) => inScope(doc, scope) && doc.requestId === requestId),
      )
    },
    async get(scope: ReviewScope, id: string) {
      const doc = rows.get(id)

      return doc && inScope(doc, scope) ? copy(doc) : null
    },
    async claim(args: ClaimArgs) {
      if (state.failClaim) throw new Error('write concern timeout')
      const doc = rows.get(args.id)

      if (
        !doc ||
        !inScope(doc, args.scope) ||
        doc.revision !== args.revision ||
        doc.proposalDigest !== args.proposalDigest ||
        doc.status !== 'pending' ||
        doc.expiresAt.getTime() <= now()
      ) {
        return null
      }
      const before = structuredClone(doc)

      Object.assign(doc, {
        status: args.to,
        attemptId: args.attemptId,
        decidedAt: new Date(now()),
        ...(args.finalDigest ? { finalDigest: args.finalDigest } : {}),
      })
      delete doc.content
      await state.afterClaim?.()

      return before
    },
    async finish(args: { id: string; attemptId: string; status: ReviewStatus; reason?: string }) {
      if (state.failFinish) throw new Error('write concern timeout')
      const doc = rows.get(args.id)

      if (!doc || doc.attemptId !== args.attemptId || doc.status !== 'executing') return false
      Object.assign(doc, {
        status: args.status,
        reason: args.reason ?? args.status,
        finishedAt: new Date(now()),
      })

      return true
    },
    async expirePending() {
      let count = 0

      for (const doc of rows.values()) {
        if (doc.status === 'pending' && doc.expiresAt.getTime() <= now()) {
          Object.assign(doc, { status: 'expired', reason: 'expired', finishedAt: new Date(now()) })
          delete doc.content
          count += 1
        }
      }

      return count
    },
    async listPending(scope: ReviewScope) {
      const items = [...rows.values()]
        .filter((doc) => inScope(doc, scope) && doc.status === 'pending')
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map((doc) => structuredClone(doc))

      return { items, nextCursor: null }
    },
    async listReceipts(scope: ReviewScope) {
      return [...rows.values()]
        .filter((doc) => inScope(doc, scope) && doc.status !== 'pending')
        .sort((a, b) => outcomeAt(b) - outcomeAt(a) || (a._id < b._id ? 1 : -1))
        .map(({ content: _, ...doc }) => structuredClone(doc) as GmailReview)
    },
  }

  return state
}
