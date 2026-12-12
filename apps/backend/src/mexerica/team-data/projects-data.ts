// What projects keep (MEP-500), for the registry.
import { db } from '@/lib/db'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

const projects = () => db().collection<{ memberIds: string[] }>('mexerica_projects')

export const PROJECTS_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_projects',
  holds:
    "The team's projects: names, GitHub repository names and branches, instructions, who sees each",
  exported: false,
  why: 'Projects need their own ZIP part first; a team imported elsewhere makes them again',
  eraseTeam: (teamId) => projects().deleteMany({ teamId: sameTeam(teamId) }),
  // A person's own projects go with them; a project shared with the team stays, without their name on it.
  eraseAccount: async (userId) => {
    await projects().deleteMany({ createdBy: userId, visibility: { $ne: 'team' } })
    await projects().updateMany({ memberIds: userId }, { $pull: { memberIds: userId } })
    await projects().updateMany({ createdBy: userId }, { $set: { createdBy: '' } })
  },
}
