// The data behind approval cards: MCP presentation proofs, reviewed Gmail messages (MEP-805) and
// the reports a person sends to the Mexerica team from a card (MEP-991).
import { GMAIL_REVIEW_DATA } from './gmail-review-data'
import { MCP_DISCOVERY_DATA } from './mcp-discovery-data'
import { SUPPORT_TICKET_DATA } from './support-ticket-data'

import type { TeamDataEntry } from './registry'

export const APPROVAL_DATA: TeamDataEntry[] = [
  ...MCP_DISCOVERY_DATA,
  ...GMAIL_REVIEW_DATA,
  ...SUPPORT_TICKET_DATA,
]
