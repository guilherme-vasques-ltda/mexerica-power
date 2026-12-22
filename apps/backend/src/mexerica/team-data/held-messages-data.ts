// What held webhook deliveries (MEP-1558) keep, for the registry.
import { heldMessageRates, heldMessages } from '../held-messages/store'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

export const HELD_MESSAGES_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_held_messages',
    holds: 'Suspicious webhook messages held until their owner runs them or marks them as read',
    exported: false,
    why: "A held message belongs to this server's automation and conversation",
    eraseTeam: (teamId) => heldMessages().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => heldMessages().deleteMany({ userId }),
  },
  {
    collection: 'mexerica_held_message_rates',
    holds: 'When each automation last had messages held, for the hourly limit',
    exported: false,
    why: 'Rate limit state',
    eraseTeam: (teamId) => heldMessageRates().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => heldMessageRates().deleteMany({ userId }),
    expiresWithin: '2 hours',
  },
]
