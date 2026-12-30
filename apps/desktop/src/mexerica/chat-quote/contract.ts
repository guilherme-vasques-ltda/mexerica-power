// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { AgentMessageReply } from '../../api/mention-types.ts'

export const MAX_QUOTE_TEXT_CHARS = 500

export type ComposerQuote = AgentMessageReply & { excerpt?: boolean }

export type QuoteSelectionTarget = {
  messageId: string
  authorName: string
  text: string
}

// eslint-disable-next-line no-control-regex -- intentionally stripping ASCII control bytes
const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g

/** Normalizes selected message text and bounds it to `MAX_QUOTE_TEXT_CHARS` codepoints. */
export function sanitizeQuoteSelectionText(raw: string): string {
  const cleaned = raw
    .replace(CONTROL_CHARS_RE, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  if (!cleaned) return ''
  const codepoints = Array.from(cleaned)

  if (codepoints.length <= MAX_QUOTE_TEXT_CHARS) return cleaned

  return `${codepoints
    .slice(0, MAX_QUOTE_TEXT_CHARS - 1)
    .join('')
    .trimEnd()}…`
}

/** DOM attributes marking a message element as eligible for selection quoting. */
export function quotableMessageAttrs(messageId: string, authorName: string) {
  return {
    'data-quotable-message-id': messageId,
    'data-quotable-author': authorName,
  } as const
}

/** DOM attributes for quoting an assistant message, preferring Bot title in Bot chats. */
export function assistantQuoteAttrs(
  messageId: string,
  tab: { isBot?: boolean; title?: string },
  senderName?: string,
  fallback = '',
) {
  return quotableMessageAttrs(
    messageId,
    senderName?.trim() || (tab.isBot && tab.title?.trim()) || fallback,
  )
}

/** Whether `sanitizeQuoteSelectionText` left out the end of what the person picked. */
export const wasShortened = (excerpt: string) =>
  excerpt.endsWith('…') && Array.from(excerpt).length > MAX_QUOTE_TEXT_CHARS - 20
