// What the check of outside text keeps, for the registry (MEP-1744). No text and no key.
import { eraseAccountDestinations } from '../destinations/store'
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
    holds: 'Which conversations must ask before acting, never what was read',
    exported: false,
    why: 'A mark that is over once the owner writes again',
    eraseTeam: (teamId) => suspectTurns().deleteMany({ teamId: sameTeam(teamId) }),
    expiresWithin: '36 hours',
  },
  {
    collection: 'mexerica_outside_destinations',
    holds:
      'Which addresses the Agents of each person read in outside text, as a hash with the names beside them, and the ones the person approved',
    exported: false,
    why: "A person's own approvals, not team data",
    eraseAccount: eraseAccountDestinations,
  },
]
