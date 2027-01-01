// What a project's deliverables keep (MEP-1296), for the registry. Listed before the projects, so
// a person's erasure still finds which of their projects go with them.
import { db } from '@/lib/db'
import { purgeExpiredDeliverables } from '@/mexerica/projects/deliverables/store'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'
import type { Collection } from 'mongodb'

const deliverables = () => db().collection('mexerica_project_deliverables')
const projects = () =>
  db().collection<{ _id: string; teamId: string; createdBy: string; visibility: string }>(
    'mexerica_projects',
  )

/** A person's own projects go with them, and so do the rows `collection` keeps for those projects. */
export async function eraseOwnProjectRows(
  collection: Collection,
  userId: string,
  key: 'projectId' | '_id' = 'projectId',
) {
  const own = await projects()
    .find({ createdBy: userId, visibility: { $ne: 'team' } }, { projection: { _id: 1, teamId: 1 } })
    .toArray()

  if (own.length)
    await collection.deleteMany({
      $or: own.map((project) => ({ teamId: project.teamId, [key]: project._id })),
    })
}

export const DELIVERABLES_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_project_deliverables',
  holds:
    "Each project's deliverables: titles, folders, kinds, states, Markdown text, links and who wrote them, including those in the project's trash and who put them there",
  exported: false,
  why: 'Projects need their own ZIP part first; a team imported elsewhere makes them again',
  eraseTeam: (teamId) => deliverables().deleteMany({ teamId: sameTeam(teamId) }),
  // The person's own projects go with them, and so does all they hold; elsewhere the text stays
  // without their name on it.
  eraseAccount: async (userId) => {
    await eraseOwnProjectRows(deliverables(), userId)
    await deliverables().updateMany({ 'source.userId': userId }, { $set: { 'source.userId': '' } })
    await deliverables().updateMany({ deletedBy: userId }, { $set: { deletedBy: '' } })
  },
  // What waited 30 days in a project's trash goes for good, with its comments and versions.
  sweep: () => purgeExpiredDeliverables(new Date()),
}
