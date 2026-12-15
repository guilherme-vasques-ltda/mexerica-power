import { chatReceipts } from '../chat-receipts/acceptance'
import { eraseLabUploads } from '../chat-receipts/upload-lab-store'
import { eraseLabQuota } from '../chat-receipts/upload-lab-window'

import { COMPUTER_WAIT_TEAM_DATA } from './computer-wait-data'

import type { TeamDataEntry } from './registry'

export const CHAT_RECEIPT_TEAM_DATA: TeamDataEntry[] = [
  // Held sends for an offline computer are delivery state too (MEP-796).
  ...COMPUTER_WAIT_TEAM_DATA,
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
  {
    collection: 'mexerica_upload_lab_receipts',
    holds: 'Scoped attachment transfer receipts and ticket reservations in local laboratory runs',
    exported: false,
    why: 'A transfer reservation only belongs to the server and storage that created it',
    eraseTeam: async (teamId) => {
      await eraseLabUploads({ 'scope.team': teamId })
      await eraseLabQuota({ team: teamId })
    },
    eraseAccount: async (userId) => {
      await eraseLabUploads({ $or: [{ 'scope.account': userId }, { 'scope.owner': userId }] })
      await eraseLabQuota({ account: userId })
    },
  },
]
