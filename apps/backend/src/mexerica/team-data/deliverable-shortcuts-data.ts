// What a person's shortcuts to deliverables keep (MEP-2645), for the registry.
import { db } from '@/lib/db'

import { eraseOwnProjectRows } from './project-deliverables-data'
import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

const shortcuts = () => db().collection('mexerica_deliverable_shortcuts')

export const DELIVERABLE_SHORTCUTS_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_deliverable_shortcuts',
  holds: "Each person's own shortcuts to project deliverables: ids and when it was made, no title",
  exported: false,
  why: 'They point to deliverables, which are not in the ZIP either',
  eraseTeam: (teamId) => shortcuts().deleteMany({ teamId: sameTeam(teamId) }),
  eraseAccount: async (userId) => {
    await eraseOwnProjectRows(shortcuts(), userId)
    await shortcuts().deleteMany({ userId })
  },
}
