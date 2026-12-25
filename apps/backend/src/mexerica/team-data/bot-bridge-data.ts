import { agentAccounts } from '../bot-bridge/agents'
import { bridgeLinks } from '../bot-bridge/store'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

export const BOT_BRIDGE_DATA: TeamDataEntry = {
  collection: 'mexerica_external_bot_bridge',
  holds:
    'Private directed Bot bridge invitations, link digests, last connector contact time, pending or deduplicated requests, and the Grok routine webhook address with its sealed key',
  exported: false,
  why: 'Bridge credentials and pending deliveries cannot be moved to another installation',
  eraseTeam: (teamId) => bridgeLinks().deleteMany({ teamId: sameTeam(teamId) }),
  eraseAccount: (userId) => bridgeLinks().deleteMany({ userId }),
  expiresWithin:
    '30 days from the last connector use; unused invitations expire after ten minutes; disconnecting drops the routine key at once',
}

export const AGENT_ACCOUNTS_DATA: TeamDataEntry = {
  collection: 'mexerica_external_agent_accounts',
  holds:
    "A person's sealed API key (and Devin organization id) for talking to Capy Captains or Devin, and the ids of the Capy projects and Captains they show under team projects",
  exported: false,
  why: 'A third-party API key is a credential and cannot be moved to another installation',
  eraseTeam: (teamId) => agentAccounts().deleteMany({ teamId: sameTeam(teamId) }),
  eraseAccount: (userId) => agentAccounts().deleteMany({ userId }),
}
