import { bridgeLinks } from '../bot-bridge/store'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

export const BOT_BRIDGE_DATA: TeamDataEntry = {
  collection: 'mexerica_external_bot_bridge',
  holds:
    'Private directed Bot bridge invitations, link digests, last connector contact time and pending or deduplicated requests',
  exported: false,
  why: 'Bridge credentials and pending deliveries cannot be moved to another installation',
  eraseTeam: (teamId) => bridgeLinks().deleteMany({ teamId: sameTeam(teamId) }),
  eraseAccount: (userId) => bridgeLinks().deleteMany({ userId }),
  expiresWithin: '24 hours from enrollment; unused invitations expire after ten minutes',
}
