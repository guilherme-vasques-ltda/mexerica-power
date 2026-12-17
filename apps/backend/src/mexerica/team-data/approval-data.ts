// The data behind approval cards: MCP presentation proofs and reviewed Gmail messages (MEP-805).
import {
  eraseAccountSlackDecisionReconcileJobs,
  eraseTeamSlackDecisionReconcileJobs,
} from '../slack-decision-retry-store'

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
  {
    collection: 'mexerica_slack_decision_reconcile_jobs',
    holds: 'Short-lived durable retry jobs for Slack decision card reconciliation',
    exported: false,
    why: 'Ephemeral delivery retry outbox between server replicas',
    eraseTeam: eraseTeamSlackDecisionReconcileJobs,
    eraseAccount: eraseAccountSlackDecisionReconcileJobs,
    expiresWithin: '1 day',
  },
]
