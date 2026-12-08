// What public Bots keep for their guest turns, for the registry (MEP-207).
import { eraseGuestTurns } from '../guest-turn/store'

import type { TeamDataEntry } from './registry'

export const PUBLIC_BOTS_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_public_bots_turns',
    holds: "Which public Bot's guest turn runs in which chat, with its credential's hash",
    exported: false,
    why: 'A short-lived lease of a running turn, not data of the team',
    eraseTeam: (teamId) => eraseGuestTurns({ teamId }),
    eraseAccount: (ownerId) => eraseGuestTurns({ ownerId }),
    expiresWithin: '2 days',
  },
  {
    collection: 'mexerica_public_bots_usage',
    holds: 'How many guest turns each public Bot ran each day, and which notices its owner got',
    exported: false,
    why: 'A count of use, not data of the team',
    eraseTeam: (teamId) => eraseGuestTurns({ teamId }),
    eraseAccount: (ownerId) => eraseGuestTurns({ ownerId }),
    expiresWithin: '2 days',
  },
  {
    collection: 'mexerica_public_bots_state',
    holds: 'When this server started running with public Bots off, and the sweep cycle count',
    exported: false,
    why: 'A record of this server, not of a team',
    keptBecause: 'It holds only dates and a counter',
  },
]
