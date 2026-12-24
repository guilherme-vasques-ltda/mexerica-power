// An account blocked by the server's operators: it stays, with its data, but no sign-in starts and
// no credential it already has is accepted. Lifting the block brings back none of the old ones.
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { signOutEverywhere } from '@/lib/identity/password'
import { users } from '@/lib/identity/shared'
import { endLiveCallsOf } from '@/mexerica/voice/live-calls'

const live = (userId: string) => ({ _id: new ObjectId(userId), deletedAt: { $exists: false } })

async function endAccess(userId: string) {
  endLiveCallsOf(userId)
  await signOutEverywhere(userId)
}

/** The mark first, which already refuses everything; asking again finishes a cleanup that failed. */
export async function blockAccount(userId: string, now = new Date()): Promise<boolean> {
  const { matchedCount } = await users().updateOne(live(userId), [
    {
      $set: {
        mexericaBlockedAt: { $ifNull: ['$mexericaBlockedAt', now] },
        sessionsInvalidBefore: Math.floor(now.getTime() / 1000),
        updatedAt: now,
      },
    },
  ])

  if (!matchedCount) return false
  await endAccess(userId)

  return true
}

/** What a sign-in left behind while the block was being set goes before the block does. */
export async function unblockAccount(userId: string, now = new Date()): Promise<boolean> {
  await endAccess(userId)
  const { matchedCount } = await users().updateOne(live(userId), {
    $unset: { mexericaBlockedAt: '' },
    $set: { sessionsInvalidBefore: Math.floor(now.getTime() / 1000), updatedAt: now },
  })

  return matchedCount === 1
}

export async function assertNotBlocked(userId: string): Promise<void> {
  const blocked = await users().findOne(
    { _id: new ObjectId(userId), mexericaBlockedAt: { $exists: true } },
    { projection: { _id: 1 } },
  )

  if (blocked) throw new AppError(403, 'account_disabled', 'This account has been disabled')
}
