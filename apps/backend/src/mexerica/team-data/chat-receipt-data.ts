import { chatReceipts } from '../chat-receipts/acceptance'

import type { TeamDataEntry } from './registry'

export const CHAT_RECEIPT_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_chat_receipts',
    holds: 'Delivery receipts and the durable pending-delivery state for app messages',
    exported: false,
    why: 'A migrated conversation must not replay a delivery accepted by another server',
    eraseTeam: (teamId) => chatReceipts().deleteMany({ teamId }),
    eraseAccount: (userId) =>
      chatReceipts().deleteMany({
        $or: [{ ownerUserId: userId }, { actorUserId: userId }],
      }),
  },
]
