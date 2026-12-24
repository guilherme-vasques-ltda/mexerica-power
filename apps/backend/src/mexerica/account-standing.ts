// Whether an account the server's operators blocked is behind a request, a turn or a credential.
// Team membership does not say it: a blocked person stays in their teams, with their links and
// Triggers, so lifting the block gives everything back.
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { users } from '@/lib/identity/shared'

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
