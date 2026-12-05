import { db } from '@/lib/db'

import type { WithId } from 'mongodb'

const UPPER = /[A-Z]/u
const lowerIds = [{ $set: { teamId: { $toLower: '$teamId' }, userId: { $toLower: '$userId' } } }]

type MemberRow = { _id: string; revision: number; removedAt?: Date }
type SetupRow = { teamId: string; userId: string; toolkit: string }

/**
 * Rewrites ids an earlier build stored as it received them in the one form every read
 * uses. Attempts keep theirs: the account at Composio was opened under them, and they
 * end within minutes. A removed member's block survives the move; a setup request that
 * already exists in the stored form replaces its twin.
 */
export async function canonicalizeStoredIds() {
  const filter = { $or: [{ teamId: UPPER }, { userId: UPPER }] }

  await db().collection('mexerica_composio_connections').updateMany(filter, lowerIds)

  const members = db().collection<MemberRow>('mexerica_composio_members')

  for (const row of await members.find({ _id: UPPER }).toArray()) {
    await members.updateOne(
      { _id: row._id.toLowerCase() },
      {
        $setOnInsert: { revision: 0 },
        ...(row.removedAt ? { $max: { removedAt: row.removedAt } } : {}),
      },
      { upsert: true },
    )
    await members.deleteOne({ _id: row._id })
  }

  const setup = db().collection<SetupRow>('mexerica_composio_setup_requests')

  for (const row of await setup.find(filter).toArray()) await canonicalizeSetupRequest(row)
}

/**
 * Moves one request to the stored form, only while it still has the form it was read with,
 * so two replicas doing it together never lose it: another request in the stored form makes
 * it a duplicate, never the request itself after another replica moved it.
 */
export async function canonicalizeSetupRequest(row: WithId<SetupRow>) {
  const setup = db().collection<SetupRow>('mexerica_composio_setup_requests')
  const read = { _id: row._id, teamId: row.teamId, userId: row.userId }
  const canonical = {
    teamId: row.teamId.toLowerCase(),
    userId: row.userId.toLowerCase(),
    toolkit: row.toolkit,
  }

  if (await setup.findOne({ ...canonical, _id: { $ne: row._id } }, { projection: { _id: 1 } })) {
    await setup.deleteOne(read)

    return
  }
  await setup.updateOne(read, { $set: canonical }).catch(async (error: unknown) => {
    // Another replica stored the same request meanwhile: this one is the duplicate.
    if ((error as { code?: number } | null)?.code !== 11000) throw error
    await setup.deleteOne(read)
  })
}

let migrated: Promise<void> | undefined

/** Runs once per process before the first read that compares ids. */
export function canonicalIds() {
  migrated ??= canonicalizeStoredIds().catch((error: unknown) => {
    migrated = undefined
    throw error
  })

  return migrated
}
