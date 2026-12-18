// What the @mexericabot answer on X keeps (MEP-1071), for the registry.
import { db } from '@/lib/db'

import type { TeamDataEntry } from './registry'

const acks = () => db().collection<{ _id: string }>('mexerica_x_bot_acks')
const links = () => db().collection<{ _id: string }>('mexerica_x_links')

export const X_BOT_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_x_bot_acks',
    holds:
      'Each X post a person saved through the extension that asked for the bot answer: the post id, their reply text and what X answered',
    exported: false,
    why: 'Limits and deduplication state for a public action on X',
    eraseTeam: (teamId) => acks().deleteMany({ teamId }),
    eraseAccount: (userId) => acks().deleteMany({ userId }),
    expiresWithin: '30 days',
  },
  {
    collection: 'mexerica_x_links',
    holds: "Each person's linked X account: its id and handle, no token",
    exported: false,
    why: 'An identity of the person, proven by their own sign-in to X',
    eraseAccount: (userId) => links().deleteOne({ _id: userId }),
  },
  {
    collection: 'mexerica_x_bot_quota',
    holds: 'Answer counters per person and for the server, per hour and per day',
    exported: false,
    why: 'Rate limit state',
    expiresWithin: 'two of its counting windows',
  },
  {
    collection: 'mexerica_x_bot_tokens',
    holds:
      "The server's sealed OAuth tokens for the bot's own X account, and connections in progress",
    exported: false,
    why: 'A credential of the server, not of a team or a person',
    keptBecause: 'It belongs to the server operator; no team or person data is in it',
  },
]
