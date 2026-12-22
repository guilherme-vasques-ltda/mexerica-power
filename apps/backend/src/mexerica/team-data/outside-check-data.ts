// What the check of outside text keeps, for the registry (MEP-1744). No text and no key.
import { eraseAccountOutsideCheck } from '../outside-check/store'
import { suspectTurns } from '../outside-check/suspect-turn'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

export const OUTSIDE_CHECK_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_outside_check',
    holds: 'Whether each person turned on the check of outside text, and the last problem of a key',
    exported: false,
    why: "A person's own choice, made with their own keys, not team data",
    eraseAccount: eraseAccountOutsideCheck,
  },
  {
    collection: 'mexerica_outside_suspect_turns',
    holds: 'Which conversations have a turn that must ask before acting, never what was read',
    exported: false,
    why: 'A mark that is over with the turn',
    eraseTeam: (teamId) => suspectTurns().deleteMany({ teamId: sameTeam(teamId) }),
    expiresWithin: '7 days',
  },
]
