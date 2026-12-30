import { chatReceipts } from '../chat-receipts/store'
import { QUOTA_SCHEDULE_COLLECTION, quotaSchedules } from '../quota-schedule/store'

import { COMPUTER_WAIT_TEAM_DATA } from './computer-wait-data'

import type { TeamDataEntry } from './registry'

export const CHAT_RECEIPT_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: QUOTA_SCHEDULE_COLLECTION,
    holds: 'Private messages waiting for an account’s usage limit to renew',
    exported: false,
    why: 'A scheduled message is bound to its author and provider account',
    expiresWithin: '30 days after the original renewal time',
    eraseTeam: (teamId) => quotaSchedules().deleteMany({ teamId }),
    eraseAccount: (actorUserId) => quotaSchedules().deleteMany({ actorUserId }),
  },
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
