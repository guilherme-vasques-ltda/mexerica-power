// What the delegation guides keep, for the team-data registry (MEP-1304).
import { DELEGATION_GUIDES, eraseAccountGuides, eraseTeamGuides } from './store'

import type { TeamDataEntry } from '../team-data/registry'

export const DELEGATION_GUIDE_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: DELEGATION_GUIDES,
    holds:
      "The team's and each person's plain-language guide for choosing an AI when Berga delegates",
    exported: false,
    why: 'A setting of this team and its members; the default comes back on its own',
    eraseTeam: eraseTeamGuides,
    eraseAccount: eraseAccountGuides,
  },
]
