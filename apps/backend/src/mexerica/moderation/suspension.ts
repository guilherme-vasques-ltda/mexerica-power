import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { users } from '@/lib/identity/shared'

export async function assertAccountNotSuspended(userId: string) {
  if (!ObjectId.isValid(userId)) return
  const suspended = await users().findOne(
    { _id: new ObjectId(userId), moderationSuspendedAt: { $exists: true } },
    { projection: { _id: 1 } },
  )

  if (suspended) throw new AppError(403, 'account_disabled', 'This account has been disabled')
}

export async function suspendAccount(userId: string, at: Date) {
  if (!ObjectId.isValid(userId)) return false
  const _id = new ObjectId(userId)
  const updated = await users().updateOne(
    { _id, deletedAt: { $exists: false }, moderationSuspendedAt: { $exists: false } },
    {
      $set: { moderationSuspendedAt: at },
      $max: { sessionsInvalidBefore: Math.ceil(at.getTime() / 1000) },
    },
  )

  return (
    updated.matchedCount === 1 ||
    Boolean(
      await users().findOne(
        { _id, deletedAt: { $exists: false }, moderationSuspendedAt: { $exists: true } },
        { projection: { _id: 1 } },
      ),
    )
  )
}
