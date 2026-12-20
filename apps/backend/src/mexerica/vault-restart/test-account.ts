// For tests (MEP-539): a Vault owner as the server keeps one, an account created after the day the
// marks began, so with approval and the restart on its first device is trusted, as in production.
import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'

/** The day the marks began, set as a deploy sets it; an account made by a test comes after it. */
export const MARKS_BEGAN = '2000-01-01T00:00:00Z'

/** Creates the account `userId` names (a new one when absent) and returns its id. */
export async function vaultAccount(userId = new ObjectId().toHexString()) {
  await db()
    .collection('users')
    .updateOne(
      { _id: new ObjectId(userId) },
      { $setOnInsert: { createdAt: new Date() } },
      { upsert: true },
    )

  return userId
}
