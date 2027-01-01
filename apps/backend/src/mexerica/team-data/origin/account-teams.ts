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

export const othersActive = (oid: ObjectId) => ({
  members: { $elemMatch: { userId: { $ne: oid }, deletedAt: { $exists: false } } },
})

const ownedShared = (oid: ObjectId) => ({
  ownerID: oid,
  deletedAt: { $exists: false },
  ...othersActive(oid),
})

/** Whether the person owns a team someone else is still in: their account can't go before it. */
export const ownsSharedTeam = async (userId: string) =>
  Boolean(await teams().findOne(ownedShared(new ObjectId(userId)), { projection: { _id: 1 } }))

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

/** The generations in which this job linked the team as its child. */
async function linkedGenerations(target: Target, teamId: string) {
  const job = await jobs().findOne({ _id: target.jobId }, { projection: { children: 1 } })
  const prefix = `team:${teamId}:`

  return (job?.children ?? [])
    .filter((child) => child.startsWith(prefix))
    .map((child) => new Date(Number(child.slice(prefix.length))))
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
    if (await teams().countDocuments(ownedShared(target.oid), { session }))
      return 'waiting_transfer'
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
  // A team linked to this job as its child, in that generation, has its Mexerica Plugins
  // connections revoked, as a team deleted by hand does. The revocation queues and can fail
  // quietly, so only an empty store proves it. A team never linked, transferred, or restored is not
  // this account's to revoke: the connections of whoever has it now are left alone.
  effects: (target, manifest) =>
    (manifest.refs?.owned ?? []).map(({ teamId }) => ({
      key: `composio:${teamId!}`,
      run: async () => {
        const generations = (await linkedGenerations(target, teamId!)).map((at) => at.getTime())

        if (!generations.length) return true
        const team = await teams().findOne(
          { _id: new ObjectId(teamId) },
          { projection: { deletedAt: 1 } },
        )

        if (team && !generations.includes(team.deletedAt?.getTime() ?? -1)) return true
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

/** Whether the team's owner asked to delete their account: its data is kept until its own erasure. */
export async function ownerIsLeaving(teamId: string): Promise<boolean> {
  if (!ObjectId.isValid(teamId)) return false
  const team = await teams().findOne({ _id: new ObjectId(teamId) }, { projection: { ownerID: 1 } })

  return Boolean(
    team &&
    (await deletionRequests().findOne(
      { _id: team.ownerID.toHexString() },
      { projection: { _id: 1 } },
    )),
  )
}

export const deletionRequests = () =>
  db().collection<{
    _id: string
    requestedAt: Date
    dueAt: Date
    status: string
    email: string
    immediate?: true
    /** What the account could still use elsewhere has not all been ended yet (removed-use.ts). */
    cleanupPending?: true
    /** Boxes in the person's own teams still to pause: all, or these (leaving-boxes.ts). */
    boxesPending?: true | string[]
  }>('account_deletion_requests')
