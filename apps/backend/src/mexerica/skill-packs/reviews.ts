// What one person reviewed before installing or updating a skill pack: the
// preview or the update list issues a review, and the install or update must
// name it, from the same person, in the same scope, at the same commits.
import { randomBytes } from 'node:crypto'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

export const REVIEW_TTL_MS = 30 * 60 * 1000

export type PackReview = {
  _id: string
  userId: string
  scope: string
  packId: string
  kind: 'install' | 'update'
  /** The commit each reviewed skill moves to. */
  commits: Record<string, string>
  expiresAt: Date
}

const packReviews = () => db().collection<PackReview>('mexerica_skill_pack_reviews')

export type Reviews = {
  issue: (review: Omit<PackReview, '_id' | 'expiresAt'>) => Promise<string>
  find: (id: string) => Promise<PackReview | null>
}

let indexes: Promise<unknown> | undefined

/** Mongo drops a review once it expires; `reviewedCommits` still checks the time itself. */
const ready = () => {
  indexes ??= packReviews()
    .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
    .catch((error: unknown) => {
      indexes = undefined
      throw error
    })

  return indexes
}

export const reviews: Reviews = {
  issue: async (review) => {
    const _id = randomBytes(24).toString('base64url')

    await ready()

    await packReviews().insertOne({
      ...review,
      _id,
      expiresAt: new Date(Date.now() + REVIEW_TTL_MS),
    })

    return _id
  },
  find: (id) => packReviews().findOne({ _id: id }),
}

/** What this person was shown last, newest first, while it has not expired. */
export const recentReviews = (
  shown: Pick<PackReview, 'userId' | 'scope' | 'packId' | 'kind'>,
): Promise<PackReview[]> =>
  packReviews()
    .find({ ...shown, expiresAt: { $gt: new Date() } })
    .sort({ expiresAt: -1 })
    .toArray()

/** The reviewed commit of every named skill, or a refusal: review it again. */
export async function reviewedCommits(
  store: Reviews,
  reviewId: string,
  expected: { userId: string | null; scope: string; packId: string; kind: PackReview['kind'] },
  names: string[],
  now: Date = new Date(),
): Promise<Record<string, string>> {
  const review = await store.find(reviewId)
  const matches =
    review !== null &&
    expected.userId !== null &&
    review.userId === expected.userId &&
    review.scope === expected.scope &&
    review.packId === expected.packId &&
    review.kind === expected.kind &&
    review.expiresAt > now &&
    names.every((name) => name in review.commits)

  if (!matches)
    throw new AppError(
      409,
      'skill_pack_review_required',
      'Review the skill pack again before confirming',
    )

  return review.commits
}
