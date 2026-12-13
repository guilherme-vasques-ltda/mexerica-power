// Who may open the management area: one row per operator, keyed by the identity provider's issuer
// and stable subject. Read on every request, with no cache, so a revocation takes effect at once.
import type { ObjectId } from 'mongodb'

import { db } from '@/lib/db'

import { isGestaoRole } from './contract'

import type { OperatorIdentity } from './access-proof'
import type { GestaoRole } from './contract'

export type GestaoOperatorRow = {
  _id: ObjectId
  issuer: string
  subject: string
  role: GestaoRole
  grantedAt: Date
  /** Who granted it: another operator's id, or `bootstrap` for the first one. */
  grantedBy: string
  /** Every grant has an end; a renewal is a new grant. */
  expiresAt: Date
  revokedAt?: Date
  /** Every earlier grant of this operator, oldest first, with its revocation if it had one. */
  history?: GestaoGrantRecord[]
}

export type GestaoGrantRecord = Pick<
  GestaoOperatorRow,
  'role' | 'grantedAt' | 'grantedBy' | 'expiresAt' | 'revokedAt'
>

export type ActiveOperator = { id: string; role: GestaoRole }

export const gestaoOperators = () => db().collection<GestaoOperatorRow>('mexerica_gestao_operators')

let indexes: Promise<unknown> | undefined

function ensureIndexes(): Promise<unknown> {
  indexes ??= gestaoOperators()
    .createIndex({ issuer: 1, subject: 1 }, { unique: true })
    .catch((error: unknown) => {
      indexes = undefined
      throw error
    })

  return indexes
}

/** The operator's grant, if it is neither revoked nor past its end. */
export async function findActiveOperator(
  identity: OperatorIdentity,
  now = new Date(),
): Promise<ActiveOperator | null> {
  const row = await gestaoOperators().findOne({
    issuer: identity.issuer,
    subject: identity.subject,
  })

  // A grant without a real end date, or with any other shape, is not live: every grant ends.
  if (
    !row ||
    row.revokedAt ||
    !(row.expiresAt instanceof Date) ||
    row.expiresAt <= now ||
    !isGestaoRole(row.role)
  )
    return null

  return { id: row._id.toHexString(), role: row.role }
}

/** Grants or renews; the previous grant, revoked or not, moves to the operator's history. */
export async function grantOperator(input: {
  identity: OperatorIdentity
  role: GestaoRole
  grantedBy: string
  expiresAt: Date
  now?: Date
}): Promise<ActiveOperator> {
  const now = input.now ?? new Date()

  if (input.expiresAt <= now) throw new RangeError('A grant must end in the future')
  await ensureIndexes()
  const previous = {
    role: '$role',
    grantedAt: '$grantedAt',
    grantedBy: '$grantedBy',
    expiresAt: '$expiresAt',
    revokedAt: '$revokedAt',
  }
  const row = await gestaoOperators().findOneAndUpdate(
    { issuer: input.identity.issuer, subject: input.identity.subject },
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

  return { id: row._id.toHexString(), role: input.role }
}

/** Revokes at once; the row stays so the grant's history can be read. */
export async function revokeOperator(identity: OperatorIdentity, now = new Date()) {
  const result = await gestaoOperators().updateOne(
    { issuer: identity.issuer, subject: identity.subject, revokedAt: { $exists: false } },
    { $set: { revokedAt: now } },
  )

  return result.modifiedCount === 1
}
