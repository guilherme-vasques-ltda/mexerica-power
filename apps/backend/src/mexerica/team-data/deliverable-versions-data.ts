// What the saved versions of deliverables keep (MEP-1307), for the registry. Listed before the
// deliverables and the projects, so a person's erasure still finds which projects go with them.
import { db } from '@/lib/db'

import { eraseOwnProjectRows } from './project-deliverables-data'
import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

const versions = () => db().collection('mexerica_deliverable_versions')

export const DELIVERABLE_VERSIONS_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_deliverable_versions',
  holds:
    'Earlier versions of each project deliverable: its title, folder, kind, state, Markdown text, link and who saved or approved it',
  exported: false,
  why: 'They belong to the deliverables, which are not in the ZIP either',
  eraseTeam: (teamId) => versions().deleteMany({ teamId: sameTeam(teamId) }),
  // The person's own projects go with them, history and all; elsewhere the versions stay without
  // their name on them.
  eraseAccount: async (userId) => {
    await eraseOwnProjectRows(versions(), userId)
    await versions().updateMany({ 'approval.userId': userId }, { $unset: { approval: '' } })
    await versions().updateMany({ 'author.userId': userId }, { $set: { 'author.userId': '' } })
  },
}
