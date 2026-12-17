// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { getConversationBySessionId } from '@/lib/agent/db'
import { postText } from '@/lib/agent/db/channels'
import { isBot } from '@/lib/agent/db/read-state'
import { agentMessages } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'

import {
  isQuoteAdherentToOriginal,
  MAX_QUOTE_TEXT_CHARS,
  sanitizeQuoteText,
} from './text-adherence'

import type { AgentConversation } from '@/lib/agent/db'
import type { MessageMetadata } from '@/lib/agent/message-metadata'

export { MAX_QUOTE_TEXT_CHARS, sanitizeQuoteText }

export const MAX_MESSAGE_ID_CHARS = 100
export const LEGACY_REPLY_SNAPSHOT_LENGTH = 200

function snapshotFallbackText(parts: readonly unknown[] | undefined): string {
  const text = Array.from(postText(parts).trim()).slice(0, LEGACY_REPLY_SNAPSHOT_LENGTH).join('')

  return text || 'File'
}

type ClaimedQuoteObject = { messageId: string; text?: string }

function parseClaimedObject(value: unknown): ClaimedQuoteObject | undefined {
  if (!value || typeof value !== 'object') return undefined
  const record = value as { id?: unknown; messageId?: unknown; text?: unknown }
  let messageId = ''

  if (typeof record.messageId === 'string') {
    messageId = record.messageId
  } else if (typeof record.id === 'string') {
    messageId = record.id
  }

  if (!messageId || messageId.length > MAX_MESSAGE_ID_CHARS) return undefined

  return {
    messageId,
    ...(typeof record.text === 'string' ? { text: record.text } : {}),
  }
}

function resolveQuotedText(
  claimedText: string | undefined,
  originalParts: readonly unknown[] | undefined,
): string {
  if (typeof claimedText === 'string') {
    const sanitized = sanitizeQuoteText(claimedText, MAX_QUOTE_TEXT_CHARS)

    if (sanitized && isQuoteAdherentToOriginal(sanitized, originalParts)) {
      return sanitized
    }
  }

  return snapshotFallbackText(originalParts)
}

async function resolveSessionAuthorName(
  original: { role?: unknown; metadata?: unknown },
  sessionId: string,
  conversationTitle?: string,
): Promise<string> {
  const senderName = parseMessageMetadata(original.metadata)?.sender.displayName.trim()

  if (senderName) return senderName
  if (original.role === 'assistant') {
    if (conversationTitle?.trim()) return conversationTitle.trim()
    const conversation = await getConversationBySessionId(sessionId)
    const isBotChat =
      isBot(conversation) || Boolean((conversation as { berga?: unknown } | null)?.berga)

    if (isBotChat && conversation?.title.trim()) return conversation.title.trim()

    return 'Assistant'
  }

  return 'User'
}

/** Resolves and validates a client-claimed `replyTo` for a Task/Bot chat turn. */
export async function resolveSessionReplyQuote(
  ctx: { sessionId: string; ownerId: string; conversationTitle?: string },
  claimed: unknown,
): Promise<MessageMetadata['replyTo']> {
  const parsed = parseClaimedObject(claimed)

  if (!parsed) return undefined
  const original = await agentMessages().findOne({
    sessionId: ctx.sessionId,
    userId: ctx.ownerId,
    messageId: parsed.messageId,
  })

  if (!original) return undefined
  const authorName = await resolveSessionAuthorName(original, ctx.sessionId, ctx.conversationTitle)
  const text = resolveQuotedText(parsed.text, original.parts)

  return { id: original.messageId, authorName, text }
}

/** Resolves a channel reply (legacy number/string id or structured `{ messageId, text? }`). */
export async function resolveChannelReplyQuote(
  channel: Pick<AgentConversation, 'sessionId' | 'userId'>,
  ref: unknown,
): Promise<MessageMetadata['replyTo']> {
  let key: { index: number } | { messageId: string } | undefined
  let claimedText: string | undefined
  let structured = false

  if (typeof ref === 'number' && Number.isInteger(ref)) {
    key = { index: ref }
  } else if (typeof ref === 'string') {
    if (ref && ref.length <= MAX_MESSAGE_ID_CHARS) key = { messageId: ref }
  } else {
    const parsed = parseClaimedObject(ref)

    if (parsed) {
      key = { messageId: parsed.messageId }
      claimedText = parsed.text
      structured = true
    }
  }

  if (!key) return undefined
  const original = await agentMessages().findOne({
    sessionId: channel.sessionId,
    userId: channel.userId,
    ...key,
  })
  const sender = parseMessageMetadata(original?.metadata)?.sender

  if (!original || !sender) return undefined

  return {
    id: original.messageId,
    authorName: sender.displayName,
    text: structured
      ? resolveQuotedText(claimedText, original.parts)
      : snapshotFallbackText(original.parts),
  }
}
