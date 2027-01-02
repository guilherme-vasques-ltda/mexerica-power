// An account’s deletion request and operator block are recorded separately from team membership.
import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { users } from '@/lib/identity/shared'

import type { ClientSession } from 'mongodb'

/** Whether the account was marked for deletion, including after its deadline or completion. */
export async function accountDeletionRequested(userId: string, session?: ClientSession) {
  const request = await db()
    .collection<{ _id: string }>('account_deletion_requests')
    .findOne({ _id: userId }, { projection: { _id: 1 }, session })

  return request !== null
}

export const ACCOUNT_DISABLED = 'account_disabled'

/**
 * True when any of these accounts is blocked. With `issuedAt` (seconds), also when a block was
 * lifted after the credential was issued: lifting it brings back none of the old ones.
 */
export async function anyAccountBlocked(
  userIds: readonly (string | undefined)[],
  issuedAt?: number,
): Promise<boolean> {
  const ids = [...new Set(userIds)].filter((id) => id !== undefined && ObjectId.isValid(id))

  if (!ids.length) return false
  const found = await users().findOne(
    {
      _id: { $in: ids.map((id) => new ObjectId(id)) },
      $or: [
        { mexericaBlockedAt: { $exists: true } },
        ...(issuedAt === undefined
          ? []
          : [{ mexericaUnblockedAt: { $gt: new Date(issuedAt * 1000) } }]),
      ],
    },
    { projection: { _id: 1 } },
  )

  return found !== null
}

export async function assertNotBlocked(...userIds: (string | undefined)[]): Promise<void> {
  if (await anyAccountBlocked(userIds))
    throw new AppError(403, ACCOUNT_DISABLED, 'This account has been disabled')
}

export const isAccountDisabled = (error: unknown) =>
  error instanceof AppError && error.code === ACCOUNT_DISABLED
