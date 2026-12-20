// The names people give their connections, for the registry.
import { db } from '@/lib/db'

import { escape, prefix, pullNames, teamPrefix } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

const names = () => db().collection<{ _id: string }>('mexerica_connection_names')

export const CONNECTION_NAMES_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_connection_names',
    holds: 'The names people give their connections',
    exported: false,
    why: 'Each name belongs to a connection, and connections are not migrated',
    eraseTeam: async (teamId) => {
      await names().deleteMany({
        _id: { $in: [teamPrefix(`team:${teamId}:`), new RegExp(`^mcp:${escape(teamId)}$`, 'i')] },
      })
      // A person's own names list holds the names of their connections in every team.
      await pullNames(teamPrefix(`team:${teamId}:`))
    },
    eraseAccount: (userId) =>
      names().deleteMany({
        _id: prefix(`personal:${userId}:`),
      }),
  },
]
