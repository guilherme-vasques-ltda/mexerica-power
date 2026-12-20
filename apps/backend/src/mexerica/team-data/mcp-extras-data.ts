import {
  MCP_ELICITATIONS_COLLECTION,
  eraseMcpElicitationsForAccount,
  eraseMcpElicitationsForTeam,
} from '../mcp-extras/elicitation-store'

import type { TeamDataEntry } from './registry'

export const MCP_EXTRAS_DATA: TeamDataEntry[] = [
  {
    collection: MCP_ELICITATIONS_COLLECTION,
    holds:
      'Short-lived MCP form and URL elicitation prompts and their human responses during an active turn (MEP-897)',
    exported: false,
    why: 'An elicitation prompt is bound to a live MCP tool request on this server',
    eraseTeam: eraseMcpElicitationsForTeam,
    eraseAccount: eraseMcpElicitationsForAccount,
    expiresWithin: '5 minutes plus MongoDB TTL cleanup',
  },
]
