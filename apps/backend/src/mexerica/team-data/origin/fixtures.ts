// Shared seeding for the Mongo tests of the erasure of inherited data (MEP-183).
import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'

export const DAY = 24 * 60 * 60 * 1000
// Long before any other suite's rows, so only the teams and accounts seeded here are due.
export const NOW = new Date('2001-06-01T12:00:00Z')
export const ago = (days: number) => new Date(NOW.getTime() - days * DAY)

export const col = (name: string) => db().collection<Record<string, unknown>>(name)

/** A fresh id pair: the hex as the code stores it and its ObjectId. */
export function ids() {
  const oid = new ObjectId()

  return { oid, hex: oid.toHexString() }
}

export async function seedTeam(
  owner: ObjectId,
  deletedAt?: Date,
  others: ObjectId[] = [],
): Promise<ObjectId> {
  const _id = new ObjectId()

  await col('teams').insertOne({
    _id,
    name: 'team',
    avatarUrl: '',
    ownerID: owner,
    contactEmails: [],
    members: [owner, ...others].map((userId) => ({
      userId,
      role: 'ADMINISTRATOR',
      joinedAt: ago(100),
    })),
    createdAt: ago(100),
    updatedAt: ago(100),
    ...(deletedAt ? { deletedAt } : {}),
  })

  return _id
}

export async function seedUser(email: string): Promise<ObjectId> {
  const _id = new ObjectId()

  await col('users').insertOne({
    _id,
    email,
    name: email,
    username: email.split('@')[0],
    createdAt: ago(100),
    updatedAt: ago(100),
  })

  return _id
}

export const count = (name: string, filter: Record<string, unknown> = {}) =>
  col(name).countDocuments(filter)

/** Forgets the teams, requests and jobs an earlier run left due at NOW. */
export async function reset() {
  const until = new Date(NOW.getTime() + 365 * DAY)

  await col('teams').deleteMany({ deletedAt: { $lte: until } })
  await col('account_deletion_requests').deleteMany({ requestedAt: { $lte: until } })
  await col('mexerica_origin_erasure_jobs').deleteMany({})
  await col('mexerica_origin_erasure_manifests').deleteMany({})
}
