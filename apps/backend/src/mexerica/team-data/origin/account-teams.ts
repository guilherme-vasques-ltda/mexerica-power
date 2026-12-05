// The account's teams (MEP-183). A team someone else owns survives and only loses the person.
// A team the person owns with another active member waits for a transfer. A team the person
// owns alone is marked deleted, in the same transaction that links it to this job, and the
// account waits for that team's own erasure.
import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { ANY_CASE, normalizeId } from '@/mexerica/composio-departure-marks'
import { revokeComposioOnTeamDeletion } from '@/mexerica/composio-departures'

import { jobId, jobs, linkChild } from './store'

import type { Domain, Target } from './types'
import type { NuphosTeamDoc } from '@/lib/identity/shared'

const COMPOSIO_STORES = [
  'mexerica_composio_connections',
  'mexerica_composio_connection_pending',
  'mexerica_composio_revocations',
]

async function composioLeft(teamId: string) {
  for (const name of COMPOSIO_STORES)
    if (
      await db()
        .collection(name)
        .countDocuments({ teamId: normalizeId(teamId) }, { collation: ANY_CASE, limit: 1 })
    )
      return true

  return false
}

const othersActive = (oid: ObjectId) => ({
  members: { $elemMatch: { userId: { $ne: oid }, deletedAt: { $exists: false } } },
})

const ownedShared = (target: Target) => ({
  ownerID: target.oid,
  deletedAt: { $exists: false },
  ...othersActive(target.oid),
})

const memberElsewhere = (target: Target) => ({
  ownerID: { $ne: target.oid },
  'members.userId': target.oid,
})

const childId = (team: Pick<NuphosTeamDoc, '_id' | 'deletedAt'>) =>
  jobId('team', team._id.toHexString(), team.deletedAt!)

async function childrenOpen(target: Target) {
  const job = await jobs().findOne({ _id: target.jobId }, { projection: { children: 1 } })
  const children = job?.children ?? []
  const done = await jobs().countDocuments({ _id: { $in: children }, state: 'done' })

  return children.length - done
}

const ownedIds = async (target: Target) =>
  (
    await teams()
      .find({ ownerID: target.oid }, { projection: { _id: 1 } })
      .toArray()
  ).map((team) => team._id.toHexString())

export const accountTeams: Domain = {
  name: 'account-teams',
  kind: 'account',
  collections: ['teams'],
  discover: async (target) => {
    const owned = await ownedIds(target)

    return {
      counts: {
        teams: await teams().countDocuments(memberElsewhere(target)),
        owned: owned.length,
      },
      refs: { owned: owned.map((id) => ({ teamId: id })) },
    }
  },
  // In the job's transaction: a team that gains a member before it commits conflicts with it.
  block: async (target, _manifest, session) => {
    if (await teams().countDocuments(ownedShared(target), { session })) return 'waiting_transfer'
    const owned = await teams().find({ ownerID: target.oid }, { session }).toArray()

    for (const team of owned) {
      if (team.deletedAt) {
        await linkChild(target.jobId, childId(team), session)
        continue
      }
      const { modifiedCount } = await teams().updateOne(
        {
          _id: team._id,
          ownerID: target.oid,
          deletedAt: { $exists: false },
          $nor: [othersActive(target.oid)],
        },
        { $set: { deletedAt: target.now, updatedAt: target.now } },
        { session },
      )

      // Someone joined between the read and the write: the team now needs a transfer.
      if (modifiedCount !== 1) return 'waiting_transfer'
      await linkChild(target.jobId, childId({ ...team, deletedAt: target.now }), session)
    }
  },
  // A team this job marked deleted has its Mexerica Plugins connections revoked, as a team deleted
  // by hand does. The revocation queues and can fail quietly, so only an empty store proves it:
  // no connection, attempt or revocation of the team is left. A team never marked has none.
  effects: (target, manifest) =>
    (manifest.refs?.owned ?? []).map(({ teamId }) => ({
      key: `composio:${teamId!}`,
      run: async () => {
        const team = await teams().findOne(
          { _id: new ObjectId(teamId), ownerID: target.oid },
          { projection: { deletedAt: 1 } },
        )

        if (team && !team.deletedAt) return true
        if (team) await revokeComposioOnTeamDeletion(teamId!)

        return !(await composioLeft(teamId!))
      },
    })),
  // A team the person created after the manifest: found again, so its revocation is not skipped.
  stale: async (target, manifest) => {
    const known = new Set((manifest.refs?.owned ?? []).map((ref) => ref.teamId))

    return (await ownedIds(target)).some((id) => !known.has(id))
  },
  erase: async (target, _manifest, session) => {
    await teams().updateMany(
      memberElsewhere(target),
      { $pull: { members: { userId: target.oid } }, $set: { updatedAt: target.now } },
      { session },
    )
  },
  residue: async (target) => ({
    teams: await teams().countDocuments(memberElsewhere(target)),
    owned: await teams().countDocuments({ ownerID: target.oid }),
    children: await childrenOpen(target),
  }),
}

export const deletionRequests = () =>
  db().collection<{
    _id: string
    requestedAt: Date
    dueAt: Date
    status: string
    email: string
  }>('account_deletion_requests')
