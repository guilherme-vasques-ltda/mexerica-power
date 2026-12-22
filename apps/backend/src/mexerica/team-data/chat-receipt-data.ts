import { chatReceipts } from '../chat-receipts/store'

import { COMPUTER_WAIT_TEAM_DATA } from './computer-wait-data'

import type { TeamDataEntry } from './registry'

export const CHAT_RECEIPT_TEAM_DATA: TeamDataEntry[] = [
  // Held sends for an offline computer are delivery state too (MEP-796).
  ...COMPUTER_WAIT_TEAM_DATA,
  {
    collection: 'mexerica_chat_receipts',
    holds: 'Which messages an app delivered, so a repeated delivery never runs twice',
    exported: false,
    why: 'A migrated conversation must not replay a delivery accepted by another server',
    eraseTeam: (teamId) => chatReceipts().deleteMany({ teamId }),
    eraseAccount: (userId) => chatReceipts().deleteMany({ actorUserId: userId }),
  },
]
