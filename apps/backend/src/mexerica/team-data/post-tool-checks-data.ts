// Per-session opt-in declarative post-tool check settings, for the team-data registry.
import { postToolChecks } from '../post-tool-checks/store'

import type { TeamDataEntry } from './registry'

export const POST_TOOL_CHECKS_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_post_tool_checks',
    holds: 'Per-session opt-in declarative post-tool check settings',
    exported: false,
    why: 'Per-session preferences chosen again after migration',
    eraseTeam: (teamId) => postToolChecks().deleteMany({ teamId }),
    eraseAccount: (userId) => postToolChecks().deleteMany({ userId }),
  },
]
