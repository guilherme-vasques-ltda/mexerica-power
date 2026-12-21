// What the checks by declarative reads (MEP-1574) keep, for the registry: one small row per gate.
import { gateStateCollection } from '../scheduled-gate/reads/state'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

export const GATE_READS_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_gate_reads_state',
    holds:
      'Where each check before waking left off (a time or a status, a few bytes) and its last result',
    exported: false,
    why: 'It belongs to a Trigger or Loop of this server, which is not migrated',
    eraseTeam: (teamId) => gateStateCollection().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => gateStateCollection().deleteMany({ userId }),
    expiresWithin: '180 days after the last check',
  },
]
