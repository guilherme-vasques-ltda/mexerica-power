// What idle warm compaction (MEP-1208) keeps, for the registry: pending and finished compactions of recurring sessions.
import { idleCompactions } from '../idle-compaction/store'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

export const IDLE_COMPACTION_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_idle_compactions',
    holds: 'When each recurring session is due to be compacted, and how each compaction ended',
    exported: false,
    why: 'A compaction only makes sense while the session is warm on this server',
    eraseTeam: (teamId) => idleCompactions().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => idleCompactions().deleteMany({ userId }),
    expiresWithin: '30 days after its last change',
  },
]
