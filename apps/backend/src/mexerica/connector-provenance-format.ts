// Pure formatting, sanitization, HTML escaping and idempotent stamping for provenance (MEP-900).
import { stripPromptControlChars } from '@/lib/agent/prompt-text'

export type AutomationProvenanceOrigin =
  'trigger' | 'webhook' | 'reminder_task' | 'external_channel' | 'delegation'

export type ResolvedProvenance =
  | { kind: 'owner_direct' }
  | {
      kind: 'third_party'
      actorUserId: string
      displayName: string
      botTitle: string
      origin?: AutomationProvenanceOrigin
    }
  | { kind: 'automation'; origin: AutomationProvenanceOrigin; botTitle: string }

const MAX_LABEL_CHARS = 80
const LINE_BREAK_OR_TAB = /[\r\n\t\u2028\u2029]+/gu
const HTML_CLOSING_TAIL = /<\/body>\s*(?:<\/html>\s*)?$|<\/html>\s*$/iu
const HTML_TAG_PATTERN = /<(!doctype|[a-z][a-z0-9]*)\b[^>]*>/giu
const HTML_TAG_NAMES = new Set([
  '!doctype',
  'html',
  'head',
  'body',
  'p',
  'div',
  'br',
  'span',
  'table',
  'tr',
  'td',
  'ul',
  'ol',
  'li',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'a',
  'strong',
  'em',
  'b',
  'i',
])

function looksLikeHtml(text: string): boolean {
  for (const match of text.matchAll(HTML_TAG_PATTERN)) {
    const tag = match[1]?.toLowerCase()

    if (tag && HTML_TAG_NAMES.has(tag)) return true
  }

  return false
}

export function sanitizeProvenanceLabel(
  value: string | null | undefined,
  fallback: string,
  options?: { replaceDoubleQuotes?: boolean },
): string {
  if (typeof value !== 'string') return fallback
  const normalized = stripPromptControlChars(value.replace(LINE_BREAK_OR_TAB, ' '))
  const quoted = options?.replaceDoubleQuotes ? normalized.replaceAll('"', "'") : normalized
  const collapsed = quoted.replace(/\s+/gu, ' ').trim()

  if (!collapsed) return fallback

  return Array.from(collapsed).slice(0, MAX_LABEL_CHARS).join('').trim() || fallback
}

export function escapeProvenanceHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export function detectProvenanceFormat(
  hint: boolean | 'text' | 'html' | undefined,
  text: string,
): 'text' | 'html' {
  if (hint === true || hint === 'html') return 'html'
  if (hint === false || hint === 'text') return 'text'

  return looksLikeHtml(text) ? 'html' : 'text'
}

export function formatProvenanceStamp(
  provenance: ResolvedProvenance,
  format: 'text' | 'html' = 'text',
): string | null {
  if (provenance.kind === 'owner_direct') return null
  const plain =
    provenance.kind === 'third_party'
      ? `Requested by ${provenance.displayName} via Mexerica bot "${provenance.botTitle}"`
      : `Triggered automatically via Mexerica bot "${provenance.botTitle}" (${provenance.origin})`

  return format === 'html' ? `<p>${escapeProvenanceHtml(plain)}</p>` : plain
}

export function appendProvenanceStamp(
  content: string,
  provenance: ResolvedProvenance,
  options?: { format?: 'text' | 'html' },
): string {
  const format = options?.format ?? 'text'
  const stamp = formatProvenanceStamp(provenance, format)

  if (!stamp) return content
  const trimmed = content.trimEnd()

  if (!trimmed) return stamp
  if (format === 'html') {
    const tailMatch = HTML_CLOSING_TAIL.exec(trimmed)

    if (tailMatch) {
      const before = trimmed.slice(0, tailMatch.index).trimEnd()

      return before.endsWith(stamp) ? content : `${before}\n${stamp}${tailMatch[0]}`
    }

    return trimmed.endsWith(stamp) ? content : `${trimmed}\n${stamp}`
  }

  return trimmed.endsWith(stamp) ? content : `${trimmed}\n\n${stamp}`
}
