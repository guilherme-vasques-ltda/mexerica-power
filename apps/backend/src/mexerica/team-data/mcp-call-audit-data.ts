// The safe metadata of MCP tool calls (MEP-1574 slice 6), for the registry.
import { mcpCallAudit } from '../mcp-call-audit/store'

import type { TeamDataEntry } from './types'

export const MCP_CALL_AUDIT_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_mcp_call_audit',
    holds:
      'Server, tool name, time, status and sizes of each MCP tool call; never arguments, results or error text',
    exported: false,
    why: 'Short-lived audit rows that the destination records again as calls happen',
    eraseTeam: (teamId) => mcpCallAudit().deleteMany({ teamId }),
    expiresWithin: '7 days by default; the server setting allows 1 to 90 days',
  },
]
