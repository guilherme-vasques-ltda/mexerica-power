// Original clean-room implementation for Mexerica (MEP-898).
import type { ObjectId } from 'mongodb'

export const MESSAGE_SEARCH_INDEX_VERSION = 1
export const MAX_MESSAGE_TEXT_CHARS = 100_000
export const MAX_ATTACHMENT_NAMES_CHARS = 4_000
export const MAX_PER_ATTACHMENT_CHARS = 64_000
export const MAX_ATTACHMENT_TEXT_CHARS = 200_000

export type MessageSearchAttachmentEntry = {
  groupId?: string
  fileId?: string
  fileName: string
  mimeType?: string
  extractedText?: string
  extractedAt?: Date
  extractorVersion?: number
}

export type MessageSearchDoc = {
  _id: string
  teamId: string
  sessionId: string
  ownerUserId: string
  messageId: string
  messageIndex: number
  role: 'user' | 'assistant'
  senderName?: string
  messageText: string
  attachmentNames: string
  attachmentText: string
  attachments: MessageSearchAttachmentEntry[]
  messageCreatedAt: Date
  indexedAt: Date
  indexVersion: number
}

export type AttachmentTextDoc = {
  _id: string
  teamId: string
  sessionId?: string
  groupId: string
  fileId?: string
  fileName: string
  mimeType?: string
  extractedText: string
  truncated: boolean
  extractorVersion: number
  extractedAt: Date
  updatedAt: Date
}

export type AttachmentTextRecord = {
  teamId: string
  sessionId?: string
  groupId: string
  fileId?: string
  fileName: string
  mimeType?: string
  extractedText: string
  extractorVersion?: number
  extractedAt?: Date
}

export type SearchBackfillStateDoc = {
  _id: string
  lastMessageObjectId?: ObjectId
  completedAt?: Date
  updatedAt: Date
  leaseUntil?: Date
  leaseOwner?: string
}

export type HighlightRange = {
  start: number
  end: number
}

export type MessageSearchMatchFilter = 'all' | 'message' | 'attachment'

export type MessageSearchArchivedFilter = 'exclude' | 'include' | 'only'

export type MessageSearchQuery = {
  teamId: string
  viewerUserId: string
  q: string
  ownerId?: string
  match: MessageSearchMatchFilter
  archived: MessageSearchArchivedFilter
  limit: number
  cursor?: string
}

export type MessageSearchHit = {
  sessionId: string
  conversationTitle: string
  conversationKind: 'channel' | 'agent'
  agentRuntime?: string
  runtimeId?: string
  isBot: boolean
  messageId: string
  messageIndex: number
  role: 'user' | 'assistant'
  senderName?: string
  createdAt: string
  matchSource: 'message' | 'attachment'
  attachment?: {
    fileName: string
    groupId?: string
    mimeType?: string
  }
  snippet: string
  matchRanges: HighlightRange[]
}

export type MessageSearchResponse = {
  hits: MessageSearchHit[]
  nextCursor: string | null
  hasMore: boolean
  indexingPending: boolean
}
