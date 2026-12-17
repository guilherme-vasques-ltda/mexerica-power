import { writeStepGuards } from '../turn-guards/write-doubt-store'

import type { TeamDataEntry } from './registry'

export const WRITE_DOUBT_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_write_step_guards',
    holds:
      'Active and recently completed side-effecting tool execution guards per conversation for interrupted-write doubt recovery (MEP-896)',
    exported: false,
    why: 'Runtime write-execution state belongs only to the server and conversation session where tools ran',
    expiresWithin:
      'Open doubts expire after 24 hours; open, waiting-approval, closed, and settled rows expire after 7 days',
    eraseTeam: (teamId) => writeStepGuards().deleteMany({ teamId }),
  },
]
