// What conversation file moves keep, for the registry: progress of moving a
// conversation's own files to another computer.
import { config } from '@/config'

import { conversationFileMoves } from '../conversation-move/store'

import type { TeamDataEntry } from './registry'

const ttlHours = Math.round(config.fileTransfer.ttlSeconds / 3600)

export const CONVERSATION_FILE_MOVES_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_conversation_file_moves',
    holds:
      "Progress of moving a conversation's own files to another computer: names, sizes and hashes, never contents",
    exported: false,
    why: 'Short-lived transfer state',
    eraseTeam: (teamId) => conversationFileMoves().deleteMany({ teamId }),
    eraseAccount: (userId) => conversationFileMoves().deleteMany({ userId }),
    expiresWithin: `${ttlHours} hours`,
  },
]
