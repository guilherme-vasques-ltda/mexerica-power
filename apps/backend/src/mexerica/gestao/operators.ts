// Who may open the management area: one row per Mexerica account, independent of the /admin team.
// Read on every request, with no cache, so a revocation takes effect at once. Every grant has an
// end, and earlier grants stay in the row's history.
import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { users } from '@/lib/identity/shared'

import { isGestaoRole } from './contract'

import type { GestaoRole } from './contract'

export type GestaoGrantRecord = {
  role: GestaoRole
  grantedAt: Date
  /** Who granted it: another operator's id, or `server` for the server's own command. */
  grantedBy: string
  expiresAt: Date
  revokedAt?: Date
}

export type GestaoOperatorRow = GestaoGrantRecord & {
  _id: ObjectId
  /** The Mexerica account, as its id. */
  userId: string
  /** Every earlier grant of this account, oldest first, with its revocation if it had one. */
  history?: GestaoGrantRecord[]
}

export type ActiveOperator = { id: string; userId: string; role: GestaoRole }

export const gestaoOperators = () => db().collection<GestaoOperatorRow>('mexerica_gestao_operators')

let indexes: Promise<unknown> | undefined

function ensureIndexes(): Promise<unknown> {
  indexes ??= gestaoOperators()
    .createIndex({ userId: 1 }, { unique: true })
    .catch((error: unknown) => {
      indexes = undefined
      throw error
    })

  return indexes
}

/** The account's grant, if it is not revoked, ends in the future and names a known role. */
export async function findActiveOperator(
  userId: string,
  now = new Date(),
): Promise<ActiveOperator | null> {
  const row = await gestaoOperators().findOne({ userId })

  // A grant without a real end date, or with any other shape, is not live: every grant ends.
  if (
    !row ||
    row.revokedAt ||
    !(row.expiresAt instanceof Date) ||
    row.expiresAt <= now ||
    !isGestaoRole(row.role)
  )
    return null

  // A grant is only as live as its account: deleted, or with a deletion asked for, it opens nothing.
  if (!(await accountLive(userId))) return null

  return { id: row._id.toHexString(), userId, role: row.role }
}

const deletionRequests = () =>
  db().collection<{ _id: string; status: string }>('account_deletion_requests')

async function accountLive(userId: string) {
  if (!ObjectId.isValid(userId) || !/^[a-f0-9]{24}$/i.test(userId)) return false
  const [account, deletion] = await Promise.all([
    users().findOne(
      {
        _id: new ObjectId(userId),
        deletedAt: { $exists: false },
        moderationSuspendedAt: { $exists: false },
      },
      { projection: { _id: 1 } },
    ),
    deletionRequests().findOne(
      { _id: userId, status: { $ne: 'completed' } },
      { projection: { _id: 1 } },
    ),
  ])

  return Boolean(account) && !deletion
}

/** Grants or renews; the previous grant, revoked or not, moves to the history. */
export async function grantOperator(input: {
  userId: string
  role: GestaoRole
  grantedBy: string
  expiresAt: Date
  now?: Date
}): Promise<ActiveOperator> {
  const now = input.now ?? new Date()

  if (!(input.expiresAt instanceof Date) || input.expiresAt <= now)
    throw new RangeError('A grant must end in the future')
  await ensureIndexes()
  const previous = {
    role: '$role',
    grantedAt: '$grantedAt',
    grantedBy: '$grantedBy',
    expiresAt: '$expiresAt',
    revokedAt: '$revokedAt',
  }
  const row = await gestaoOperators().findOneAndUpdate(
    { userId: input.userId },
    [
      {
        $set: {
          history: {
            $concatArrays: [
              { $ifNull: ['$history', []] },
              { $cond: [{ $ifNull: ['$grantedAt', false] }, [previous], []] },
            ],
          },
        },
      },
      {
        $set: {
          role: input.role,
          grantedAt: now,
          grantedBy: input.grantedBy,
          expiresAt: input.expiresAt,
        },
      },
      { $unset: 'revokedAt' },
    ],
    { upsert: true, returnDocument: 'after' },
  )

  if (!row) throw new Error('The grant was not written')

  return { id: row._id.toHexString(), userId: input.userId, role: input.role }
}

/** Revokes at once; the row stays so the grant's history can be read. */
export async function revokeOperator(userId: string, now = new Date()) {
  const result = await gestaoOperators().updateOne(
    { userId, revokedAt: { $exists: false } },
    { $set: { revokedAt: now } },
  )

  return result.modifiedCount === 1
}

/** The account is gone: so is its access to the management area. */
export const forgetOperator = (userId: string) => gestaoOperators().deleteOne({ userId })
