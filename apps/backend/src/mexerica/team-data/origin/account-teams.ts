// The account's teams (MEP-183). A team someone else owns survives and only loses the person.
// A team the person owns with another active member waits for a transfer. A team the person
// owns alone is marked deleted, in the same transaction that links it to this job, and the
// account waits for that team's own erasure.
import { db, withTransaction } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { revokeComposioOnTeamDeletion } from '@/mexerica/composio-departures'

import { jobId, jobs, linkChild } from './store'

import type { Domain, Target } from './types'
import type { NuphosTeamDoc } from '@/lib/identity/shared'
import type { ObjectId } from 'mongodb'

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

export const accountTeams: Domain = {
  name: 'account-teams',
  kind: 'account',
  collections: ['teams'],
  discover: async (target) => ({
    counts: {
      teams: await teams().countDocuments(memberElsewhere(target)),
      owned: await teams().countDocuments({ ownerID: target.oid }),
    },
  }),
  block: async (target) => {
    if (await teams().countDocuments(ownedShared(target))) return 'waiting_transfer'
    const owned = await teams().find({ ownerID: target.oid }).toArray()

    for (const team of owned) {
      if (team.deletedAt) {
        await withTransaction((session) => linkChild(target.jobId, childId(team), session))
        continue
      }
      let marked = false

      await withTransaction(async (session) => {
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

        marked = modifiedCount === 1
        if (marked)
          await linkChild(target.jobId, childId({ ...team, deletedAt: target.now }), session)
      })
      // Someone joined between the read and the write: the team now needs a transfer.
      if (!marked) return 'waiting_transfer'
      await revokeComposioOnTeamDeletion(team._id.toHexString())
    }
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
