import { db } from '@/lib/db'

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

  for (const row of await setup.find(filter).toArray()) {
    const canonical = {
      teamId: row.teamId.toLowerCase(),
      userId: row.userId.toLowerCase(),
      toolkit: row.toolkit,
    }

    if (await setup.findOne(canonical, { projection: { _id: 1 } })) {
      await setup.deleteOne({ _id: row._id })
    } else {
      await setup.updateOne({ _id: row._id }, { $set: canonical })
    }
  }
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
