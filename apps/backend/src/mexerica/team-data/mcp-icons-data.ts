// The icons a team gives its custom MCP connections (MEP-1058), for the registry.
import { mcpConnectionIcons } from '../mcp-connection-icons'

import type { TeamDataEntry } from './registry'

export const MCP_ICONS_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_mcp_connection_icons',
    holds: 'The icon a team picked for each of its custom MCP connections',
    exported: false,
    why: 'Each icon belongs to a connection, and connections are not migrated',
    eraseTeam: (teamId) => mcpConnectionIcons().deleteMany({ teamId }),
  },
]
