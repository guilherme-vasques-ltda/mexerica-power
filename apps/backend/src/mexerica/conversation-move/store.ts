// MEP-1353: the move of a conversation's own files to another computer, kept
// between the move that starts it and the worker or sweep that finishes it.
import { db } from '@/lib/db'

import type { ConversationFileArea } from './files-manifest'

export type ConversationFileMoveFile = {
  area: ConversationFileArea
  path: string
  size: number
  sha256: string
  groupId?: string
  state: 'pending' | 'staged' | 'delivered' | 'failed'
}

export type ConversationFileMoveStatus =
  'staging' | 'importing' | 'done' | 'partial' | 'failed' | 'expired' | 'superseded'

export type ConversationFileMove = {
  _id: string
  teamId: string
  userId: string
  sessionId: string
  fromRuntimeId: string
  toRuntimeId: string
  sourceHomeEpoch: number
  files: ConversationFileMoveFile[]
  status: ConversationFileMoveStatus
  createdAt: Date
  expiresAt: Date
  lease?: string
  leaseUntil?: Date
  retryAfter?: Date
}

export const conversationFileMoves = () =>
  db().collection<ConversationFileMove>('mexerica_conversation_file_moves')

export function setupConversationFileMoveIndexes() {
  return Promise.all([
    conversationFileMoves().createIndex({ sessionId: 1, createdAt: -1 }),
    conversationFileMoves().createIndex({ status: 1, retryAfter: 1 }),
    conversationFileMoves().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  ])
}
