import { ObjectId } from 'mongodb'

import {
  deletionPending,
  pruneAvatars,
  storedAvatar,
  uploadedAvatarURL,
} from '@/lib/identity/avatar-upload'
import { users } from '@/lib/identity/shared'

import { publicationReviewEnabled } from './names'
import { reviewed, reviewSummary } from './state'

import type { RejectionReason } from './state'

const active = { deletedAt: { $exists: false }, moderationSuspendedAt: { $exists: false } }

export async function ownAvatarReview(userId: string) {
  if (!publicationReviewEnabled() || !ObjectId.isValid(userId)) return {}
  const user = await users().findOne(
    { _id: new ObjectId(userId), ...active },
    { projection: { avatarReview: 1 } },
  )

  return { reviewsProfilePhotos: true, ...reviewSummary(user?.avatarReview) }
}

export async function pendingAvatars(before: ObjectId | undefined, limit: number) {
  const found = await users()
    .find(
      {
        ...active,
        'avatarReview.status': 'pending',
        ...(before ? { 'avatarReview.id': { $lt: before } } : {}),
      },
      { projection: { 'avatarReview.id': 1, 'avatarReview.submittedAt': 1 } },
    )
    .sort({ 'avatarReview.id': -1 })
    .limit(limit)
    .toArray()

  return found.flatMap(({ avatarReview }) =>
    avatarReview
      ? [
          {
            kind: 'avatar' as const,
            id: avatarReview.id.toHexString(),
            submittedAt: avatarReview.submittedAt,
          },
        ]
      : [],
  )
}

async function avatarCandidate(id: ObjectId) {
  const user = await users().findOne(
    { ...active, 'avatarReview.id': id, 'avatarReview.status': 'pending' },
    { projection: { avatarReview: 1 } },
  )
  const review = user?.avatarReview

  return user && review?.status === 'pending' && !(await deletionPending(user._id.toHexString()))
    ? { userId: user._id, review }
    : null
}

export async function previewAvatar(id: ObjectId) {
  const found = await avatarCandidate(id)

  if (!found) return null
  const bytes = await storedAvatar(found.userId, found.review.candidate.hash)

  return { image: bytes ? Buffer.from(bytes).toString('base64') : null }
}

export async function decideAvatar(id: ObjectId, reason: RejectionReason | undefined, now: Date) {
  const found = await avatarCandidate(id)

  if (!found) return false
  const { userId, review } = found
  const owner = userId.toHexString()
  const { hash } = review.candidate

  if (reason === undefined && !(await storedAvatar(userId, hash))) return false
  const result = await users().updateOne(
    { _id: userId, ...active, 'avatarReview.id': id, 'avatarReview.status': 'pending' },
    {
      $set: {
        avatarURL: reason === undefined ? uploadedAvatarURL(owner, hash) : '',
        avatarReview: reviewed(review, reason, now),
        updatedAt: now,
      },
    },
  )

  if (result.modifiedCount) await pruneAvatars(owner)

  return Boolean(result.modifiedCount)
}
