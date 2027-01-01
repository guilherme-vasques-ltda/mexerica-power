// What the corrections of deliverables keep (MEP-2646), for the registry. Listed before the
// deliverables and the projects, so a person's erasure still finds which projects go with them.
import { db } from '@/lib/db'

import { eraseOwnProjectRows } from './project-deliverables-data'
import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

const corrections = () => db().collection('mexerica_deliverable_corrections')

export const DELIVERABLE_CORRECTIONS_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_deliverable_corrections',
  holds:
    'Corrections project deliverables still need: the problem, the versions it was reported and confirmed on, and who did each',
  exported: false,
  why: 'They belong to the deliverables, which are not in the ZIP either',
  eraseTeam: (teamId) => corrections().deleteMany({ teamId: sameTeam(teamId) }),
  // The person's own projects go with them; elsewhere the record stays without their name on it.
  eraseAccount: async (userId) => {
    await eraseOwnProjectRows(corrections(), userId)
    await corrections().updateMany(
      { 'history.by.userId': userId },
      { $set: { 'history.$[mine].by.userId': '' } },
      { arrayFilters: [{ 'mine.by.userId': userId }] },
    )
    for (const field of ['candidate.by.userId', 'confirmation.userId'])
      await corrections().updateMany({ [field]: userId }, { $set: { [field]: '' } })
  },
}
