// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { composerDomText } from '../../../mexerica/chat/composerDomText.ts'

import type { AgentMessageMention } from '../../../api/agent-types'
import type { PastedTextSegmentWithOffset } from '../../../lib/pastedText'

export const MENTION_ATTR = 'data-mention-user-id'

export type DraftMentionSpan = AgentMessageMention & { offset: number }
export type DraftPasteSpan = { start: number; end: number }

export function collectDraftSpans(el: HTMLElement | null) {
  const mentions: DraftMentionSpan[] = []
  const pastes: DraftPasteSpan[] = []
  const text = composerDomText(el, (node, token, offset) => {
    const id = node.getAttribute?.(MENTION_ATTR)
    const displayName = token.startsWith('@') ? token.slice(1) : ''

    if (id && displayName) mentions.push({ offset, id, displayName })
    if (node.dataset?.pastedText !== undefined)
      pastes.push({ start: offset, end: offset + token.length })
  })

  return { text, mentions, pastes }
}

/** UTF-16 offsets in the same text the composer saves and sends. */
export function mentionedChipOffsets(el: HTMLElement | null): DraftMentionSpan[] {
  return collectDraftSpans(el).mentions
}

export function mentionedChipOffsetsFor(el: HTMLElement | null, sentText: string) {
  const { text, mentions } = collectDraftSpans(el)
  const shift = text.trim() === sentText ? text.length - text.trimStart().length : 0

  return mentions
    .map((span) => ({ ...span, offset: span.offset - shift }))
    .filter((span) => span.offset >= 0 && sentText.startsWith(`@${span.displayName}`, span.offset))
}

export function pasteSegments(text: string, spans: DraftPasteSpan[]) {
  const segments: PastedTextSegmentWithOffset[] = []
  let cursor = 0

  for (const { start, end } of spans) {
    if (start < cursor || end > text.length || start >= end) continue
    if (start > cursor)
      segments.push({ start: cursor, end: start, text: text.slice(cursor, start), pasted: false })
    segments.push({ start, end, text: text.slice(start, end), pasted: true })
    cursor = end
  }
  if (cursor < text.length)
    segments.push({ start: cursor, end: text.length, text: text.slice(cursor), pasted: false })

  return segments
}

export function parsePasteSpans(value: unknown): DraftPasteSpan[] | undefined {
  if (!Array.isArray(value)) return undefined

  return value.filter(
    (span): span is DraftPasteSpan =>
      Number.isSafeInteger(span?.start) && Number.isSafeInteger(span?.end),
  )
}

export function parseMentionSpans(value: unknown): DraftMentionSpan[] | undefined {
  if (!Array.isArray(value)) return undefined
  const spans = value.flatMap((item: Partial<DraftMentionSpan> | null) =>
    typeof item?.id === 'string' &&
    item.id &&
    typeof item.displayName === 'string' &&
    item.displayName &&
    typeof item.offset === 'number' &&
    Number.isSafeInteger(item.offset) &&
    item.offset >= 0
      ? [{ offset: item.offset, id: item.id, displayName: item.displayName }]
      : [],
  )

  return spans.length > 0 ? spans : undefined
}
