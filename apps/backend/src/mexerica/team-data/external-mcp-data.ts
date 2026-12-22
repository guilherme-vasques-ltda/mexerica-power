// Apps a person let read their Bots' names and state (MEP-1600), for the registry.
import { externalConnections, externalKeys } from '../external-mcp/collections'

import type { TeamDataEntry } from './types'

const again = 'The person gives another app permission again on the new server'

export const EXTERNAL_MCP_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_external_mcp_connections',
    holds: 'Which of their own Bots a person let another app see, in which team and until when',
    exported: false,
    why: again,
    eraseTeam: (teamId) => externalConnections().deleteMany({ teamId }),
    eraseAccount: (userId) => externalConnections().deleteMany({ userId }),
    expiresWithin: '30 days',
  },
  {
    collection: 'mexerica_external_mcp_keys',
    holds:
      'Hashes of the short keys each connected app holds, with the team and person behind them',
    exported: false,
    why: again,
    eraseTeam: (teamId) => externalKeys().deleteMany({ teamId }),
    eraseAccount: (userId) => externalKeys().deleteMany({ userId }),
    expiresWithin: '30 days',
  },
  {
    collection: 'mexerica_external_mcp_clients',
    holds: 'The name and return addresses an app registered for itself; no team or person',
    exported: false,
    why: 'Each app registers itself again on the new server',
    expiresWithin: '90 days after its last approval',
  },
  {
    collection: 'mexerica_external_mcp_requests',
    holds: 'An authorization request the person has not answered yet; no team or person',
    exported: false,
    why: 'It lasts minutes and is only valid on this server',
    expiresWithin: '10 minutes',
  },
]
