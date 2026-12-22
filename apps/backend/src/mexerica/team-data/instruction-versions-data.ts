import { db } from '@/lib/db'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

const versions = () => db().collection('mexerica_bot_instruction_versions')

/** What the saved versions of a Bot's instructions keep (MEP-1792). */
export const INSTRUCTION_VERSIONS_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_bot_instruction_versions',
  holds: 'Earlier texts of each Bot’s standing instructions and how each one came to be',
  exported: false,
  why: 'The compatible team ZIP carries only the instructions a Bot follows now',
  eraseTeam: (teamId) => versions().deleteMany({ teamId: sameTeam(teamId) }),
  eraseAccount: (userId) => versions().deleteMany({ userId }),
}
