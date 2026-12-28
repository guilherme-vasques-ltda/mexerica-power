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
  missingPages?: number[]
  extractedAt?: Date
  extractorVersion?: number
  /** Who sent the file: outside a channel, only this person can open it. */
  uploadedBy?: string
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

/**
 * 'pending' waits to be read; 'unreadable' has no text to find (scanned, protected, damaged, too
 * large, gone, or stopped the reader every time); 'removed' is a file the person deleted, kept
 * without text so it is not read again.
 */
export type AttachmentReadState = 'pending' | 'read' | 'unreadable' | 'removed'

export type AttachmentTextDoc = {
  _id: string
  state?: AttachmentReadState
  /** The conversation's owner, whose account deletion takes the text. */
  ownerUserId?: string
  uploadedBy?: string
  attempts?: number
  retryAt?: Date
  teamId: string
  sessionId?: string
  groupId: string
  fileId?: string
  fileName: string
  mimeType?: string
  extractedText: string
  truncated: boolean
  missingPages?: number[]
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
  /** The file has more text than was read. */
  partial?: boolean
  missingPages?: number[]
  /** The text answers a queued file, so one erased meanwhile stays erased. */
  queued?: true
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
  /** Also search the text inside attached files. */
  inFiles?: boolean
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
    fileId?: string
    mimeType?: string
    /** The page the excerpt is on, when the words were found inside the file. */
    page?: number
    missingPages?: number[]
    /** The file of a .zip the excerpt is on, when the words were found inside it. */
    inside?: string
  }
  snippet: string
  matchRanges: HighlightRange[]
}

export type MessageSearchResponse = {
  hits: MessageSearchHit[]
  nextCursor: string | null
  hasMore: boolean
  indexingPending: boolean
  /** Present when this server searches inside files: the names of the ones it could not read. */
  files?: { unread: string[] }
}
