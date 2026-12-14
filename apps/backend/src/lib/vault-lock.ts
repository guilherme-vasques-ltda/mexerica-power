// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import type { ClientSession } from 'mongodb'

/** Longer than any write here takes; a crashed holder frees the vault after it. */
const LOCK_MS = 30_000
const locks = () => db().collection<{ _id: string; token: string; until: Date }>('vault_locks')

/** One write of a user's vault at a time: each checks the devices or items it writes against. */
export async function exclusive<T>(
  userId: string,
  body: () => Promise<T>,
  session?: ClientSession,
): Promise<T> {
  const token = randomUUID()
  const now = new Date()

  try {
    // Matches only an expired lock; a held one makes the upsert collide on _id.
    await locks().updateOne(
      { _id: userId, until: { $lt: now } },
      { $set: { token, until: new Date(now.getTime() + LOCK_MS) } },
      { upsert: true, session },
    )
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) {
      throw new AppError(409, 'vault_busy', 'Another change to this vault is in progress; retry')
    }
    throw error
  }
  if (session) {
    const result = await body()

    await locks().deleteOne({ _id: userId, token }, { session })

    return result
  }
  try {
    return await body()
  } finally {
    await locks().deleteOne({ _id: userId, token })
  }
}
