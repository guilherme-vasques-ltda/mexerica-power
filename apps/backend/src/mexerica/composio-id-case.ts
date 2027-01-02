import { db } from '@/lib/db'
import { isDuplicateKey } from '@/mexerica/duplicate-key'

import { currentMembership, normalizeId } from './composio-departure-marks'

import type { WithId } from 'mongodb'

const UPPER = /[A-Z]/u
const lowerIds = [{ $set: { teamId: { $toLower: '$teamId' }, userId: { $toLower: '$userId' } } }]

const INDEX_NOT_FOUND = [26, 27]

type MemberRow = { _id: string; revision: number; removedAt?: Date }
type SetupRow = { teamId: string; userId: string; toolkit: string }

/**
 * The first setup request index was unique per person and service across teams: while it
 * exists, moving a request can collide with the same person's request in another team.
 */
export async function dropPersonServiceIndex() {
  await db()
    .collection('mexerica_composio_setup_requests')
    .dropIndex('userId_1_toolkit_1')
    .catch((error: unknown) => {
      if (!INDEX_NOT_FOUND.includes((error as { code?: number } | null)?.code ?? 0)) throw error
    })
}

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

  await dropPersonServiceIndex()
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

  const twin = () =>
    setup.findOne({ ...canonical, _id: { $ne: row._id } }, { projection: { _id: 1 } })

  if (await twin()) {
    await setup.deleteOne(read)

    return
  }
  await setup.updateOne(read, { $set: canonical }).catch(async (error: unknown) => {
    // Only another replica's copy under the full key makes this one the duplicate.
    if (!isDuplicateKey(error) || !(await twin())) throw error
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

/** For tests: the next read runs the move again, as a new process would. */
export function forgetCanonicalIds() {
  migrated = undefined
}

/**
 * One form for every catalog lookup and write, given once rows an earlier build stored in
 * another case are moved, so an id in another case finds the same rows.
 */
export async function canonicalPair(teamId: string, userId: string) {
  await canonicalIds()

  return { teamId: normalizeId(teamId), userId: normalizeId(userId) }
}

/** The member a catalog read is for, with whether a row belongs to their current entry. */
export async function catalogOwner(teamId: string, userId: string) {
  const owner = await canonicalPair(teamId, userId)

  return { ...owner, owns: await currentMembership(owner.teamId, owner.userId) }
}
