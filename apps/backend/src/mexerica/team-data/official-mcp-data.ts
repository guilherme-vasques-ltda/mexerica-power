// The official MCP sign-ins (MEP-1032), for the registry: each is a personal credential, so none
// is exported; deleting a team or an account revokes them at the provider and removes them.
import { eraseWhere } from '../official-mcp/connections'
import { KEPT_ACCOUNTS_COLLECTION, keptAccounts } from '../official-mcp/kept-accounts'

import type { TeamDataEntry } from './registry'

const erase = {
  eraseTeam: (teamId: string) => eraseWhere({ teamId }),
  eraseAccount: (userId: string) => eraseWhere({ userId }),
}

export const OFFICIAL_MCP_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_official_mcp_connections',
    holds:
      "Each person's own sign-in to an official MCP server in a team, with its encrypted grant, the Bots they allowed and, for Neon, the id of the one project it reaches",
    exported: false,
    why: 'A sign-in to another service is a credential',
    ...erase,
  },
  {
    collection: 'mexerica_official_mcp_pending',
    holds: 'Sign-ins to an official MCP server started and not finished',
    exported: false,
    why: 'Work in progress against another service',
    expiresWithin: '10 minutes, then a day for the sweep to revoke an unclaimed grant',
    ...erase,
  },
  {
    collection: KEPT_ACCOUNTS_COLLECTION,
    holds: 'Which of these sign-ins a conversation that left its Bot may still use (ids only)',
    exported: false,
    why: 'It names sign-ins that are not migrated',
    eraseTeam: (teamId: string) => keptAccounts().deleteMany({ teamId }),
    eraseAccount: (userId: string) => keptAccounts().deleteMany({ userId }),
  },
  {
    collection: 'mexerica_official_mcp_clients',
    holds: "This server's public client id at each official MCP provider",
    exported: false,
    why: 'Server configuration shared by every team, with no personal data and no secret',
    keptBecause: 'It belongs to the server, not to a team or a person',
  },
]
