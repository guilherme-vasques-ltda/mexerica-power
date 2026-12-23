// Paused turns (MEP-1574): the reason a turn stopped and waited for a person, for the registry.
import { eraseTurnPausesOfAccount, eraseTurnPausesOfTeam } from '../turn-pause/store'

import type { TeamDataEntry } from './registry'

export const TURN_PAUSE_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_turn_pauses',
    holds:
      'Turns paused after a repeated call, a repeated cycle or repeated tool errors: the reason code, counts, a tool name, whether a teammate had asked, and who decided what to do next',
    exported: false,
    why: 'A pause belongs to a turn running on this server; another server has no turn to continue',
    expiresWithin: 'Settled pauses are removed 30 days after the decision',
    eraseTeam: eraseTurnPausesOfTeam,
    eraseAccount: eraseTurnPausesOfAccount,
  },
]
