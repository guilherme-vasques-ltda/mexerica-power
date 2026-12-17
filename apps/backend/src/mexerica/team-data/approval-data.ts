// The data behind approval cards: MCP presentation proofs and reviewed Gmail messages (MEP-805).
import { GMAIL_REVIEW_DATA } from './gmail-review-data'
import { MCP_DISCOVERY_DATA } from './mcp-discovery-data'

import type { TeamDataEntry } from './registry'

export const APPROVAL_DATA: TeamDataEntry[] = [
  ...MCP_DISCOVERY_DATA,
  ...GMAIL_REVIEW_DATA,
  {
    collection: 'mexerica_slack_decision_card_locks',
    holds: 'Short-lived distributed serialization leases for Slack decision card updates',
    exported: false,
    why: 'Ephemeral coordination lock between server replicas',
    expiresWithin: '1 minute',
  },
]
