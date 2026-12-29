import { db } from '@/lib/db'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

const runs = () => db().collection('mexerica_specialist_runs')
const settings = () => db().collection('mexerica_specialist_settings')

export const SPECIALISTS_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_specialist_runs',
    holds:
      'What the Maintenance Bot found and removed on a person’s own Mac: kinds of area, sizes and ages, never names or paths',
    exported: false,
    why: 'About one person’s computer, valid only on this server',
    eraseTeam: (teamId) => runs().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => runs().deleteMany({ userId }),
    expiresWithin: '90 days',
  },
  {
    collection: 'mexerica_specialist_settings',
    holds: 'Whether a person turned a specialist off',
    exported: false,
    why: 'A preference of one person on this server',
    eraseAccount: (userId) => settings().deleteMany({ userId }),
  },
]
