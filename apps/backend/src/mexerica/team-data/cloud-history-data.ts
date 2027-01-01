import { cloudHistory, CLOUD_HISTORY } from '../cloud-history/store'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './types'

export const CLOUD_HISTORY_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: CLOUD_HISTORY,
    holds: 'Purchase lifecycle events for billing history',
    exported: false,
    why: 'Private server-side billing history; it names only the operator who acted, by id, and keeps the reason they typed',
    eraseTeam: (teamId) => cloudHistory().deleteMany({ team: sameTeam(teamId) }),
    eraseAccount: (userId) =>
      cloudHistory().updateMany({ actorId: sameTeam(userId) }, { $unset: { actorId: '' } }),
  },
]
