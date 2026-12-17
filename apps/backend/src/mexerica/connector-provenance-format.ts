// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Pure formatting, sanitization, escaping and anti-spoofing idempotent stamping (MEP-900).
import { stripPromptControlChars } from '@/lib/agent/prompt-text'
import { AppError } from '@/lib/errors'

import { hasUnclosedHtmlHidingContext } from './connector-provenance-html'

export type AutomationProvenanceOrigin =
  'trigger' | 'webhook' | 'reminder_task' | 'external_channel' | 'delegation'

export type TokenProvenance = 'owner_direct' | AutomationProvenanceOrigin

export type ProvenanceFormat = 'text' | 'html' | 'markdown' | 'calendar'

export type ResolvedProvenance =
  | { kind: 'owner_direct' }
  | {
      kind: 'third_party'
      actorUserId: string
      displayName: string
      verifiedId: string
      botTitle: string
      origin?: AutomationProvenanceOrigin
    }
  | { kind: 'automation'; origin: AutomationProvenanceOrigin; botTitle: string }

const TOKEN_PROVENANCE_VALUES = new Set<string>([
  'owner_direct',
  'trigger',
  'webhook',
  'reminder_task',
  'external_channel',
  'delegation',
])

export function isTokenProvenance(value: unknown): value is TokenProvenance {
  return typeof value === 'string' && TOKEN_PROVENANCE_VALUES.has(value)
}

const MAX_LABEL_CHARS = 80
const LINE_BREAK_OR_TAB = /[\r\n\t\u2028\u2029]+/gu
const BIDI_OR_INVISIBLE = /[\p{Bidi_Control}\u200B-\u200D\uFEFF]/gu
const HTML_CLOSING_TAIL = /<\/body>\s*(?:<\/html>\s*)?$|<\/html>\s*$/iu
const HTML_TAG_PATTERN = /<(!doctype|[a-z][a-z0-9]*)\b[^>]*>/giu
const HTML_TAG_NAMES = new Set(
  '!doctype html head body p div br span table tr td ul ol li h1 h2 h3 h4 h5 h6 a strong em b i'.split(
    ' ',
  ),
)
const MARKDOWN_SPECIAL = /[\\`*_[\]()<>#!|~]/gu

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
  const withoutBidi = value.replace(BIDI_OR_INVISIBLE, '').replace(LINE_BREAK_OR_TAB, ' ')
  const normalized = stripPromptControlChars(withoutBidi)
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

export function escapeProvenanceMarkdown(value: string): string {
  return value.replace(MARKDOWN_SPECIAL, (ch) => `\\${ch}`)
}

export function detectProvenanceFormat(
  hint: boolean | 'text' | 'html' | undefined,
  text: string,
): 'text' | 'html' {
  if (hint === true || hint === 'html') return 'html'
  if (hint === false || hint === 'text') return 'text'

  return looksLikeHtml(text) ? 'html' : 'text'
}

export function formatProvenanceLine(provenance: ResolvedProvenance): string | null {
  if (provenance.kind === 'owner_direct') return null
  if (provenance.kind === 'third_party') {
    const requester =
      provenance.displayName === provenance.verifiedId
        ? provenance.verifiedId
        : `${provenance.displayName} (${provenance.verifiedId})`

    return `Requested by ${requester} via Mexerica bot "${provenance.botTitle}"`
  }

  return `Triggered automatically via Mexerica bot "${provenance.botTitle}" (${provenance.origin})`
}

export function formatProvenanceStamp(
  provenance: ResolvedProvenance,
  format: ProvenanceFormat = 'text',
): string | null {
  const plain = formatProvenanceLine(provenance)

  if (!plain) return null
  if (format === 'html') {
    return `<p data-mexerica-provenance="v1">${escapeProvenanceHtml(plain)}</p>`
  }
  if (format === 'markdown') return `---\n${escapeProvenanceMarkdown(plain)}`
  if (format === 'calendar') return `---\n${escapeProvenanceHtml(plain)}`

  return `---\n${plain}`
}

function endsWithDelimitedBlock(trimmed: string, block: string): boolean {
  const normalized = trimmed.replaceAll('\r\n', '\n')

  return normalized === block || normalized.endsWith(`\n\n${block}`)
}

export function appendProvenanceBlock(content: string, plainBlock: string): string {
  const trimmed = content.trimEnd()

  if (!trimmed) return plainBlock
  if (endsWithDelimitedBlock(trimmed, plainBlock)) return content

  return `${trimmed}\n\n${plainBlock}`
}

function appendHtmlProvenanceStamp(content: string, trimmed: string, stamp: string): string {
  const tailMatch = HTML_CLOSING_TAIL.exec(trimmed)
  const bodyPart = tailMatch ? trimmed.slice(0, tailMatch.index).trimEnd() : trimmed
  const tail = tailMatch ? tailMatch[0] : ''

  if (hasUnclosedHtmlHidingContext(bodyPart)) {
    throw new AppError(
      422,
      'unsafe_html_provenance_context',
      'HTML body contains an unclosed comment or hidden container that would conceal the provenance stamp',
    )
  }
  if (bodyPart.endsWith(stamp)) {
    const prefix = bodyPart.slice(0, -stamp.length)

    if (prefix.length === 0 || prefix.endsWith('\n')) return content
  }

  return `${bodyPart}\n${stamp}${tail}`
}

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/u
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/u

function stripInlineCodeSpans(line: string): string {
  let out = ''
  let i = 0

  while (i < line.length) {
    if (line[i] !== '`') {
      out += line.charAt(i)
      i += 1
      continue
    }
    let ticks = 0

    while (line[i + ticks] === '`') ticks += 1
    const closeIdx = line.indexOf('`'.repeat(ticks), i + ticks)

    if (closeIdx < 0) return out + line.slice(i)
    i = closeIdx + ticks
  }

  return out
}

export function hasUnclosedMarkdownContext(markdown: string): boolean {
  const outsideCode: string[] = []
  let fence: { ch: string; len: number } | null = null

  for (const line of markdown.split(/\r\n|\n|\r/u)) {
    if (fence) {
      const close = FENCE_CLOSE.exec(line)?.[1]

      if (close?.startsWith(fence.ch) && close.length >= fence.len) fence = null
      continue
    }
    const open = FENCE_OPEN.exec(line)

    if (open?.[1] && (!open[1].startsWith('`') || !line.slice(open[0].length).includes('`'))) {
      fence = { ch: open[1].charAt(0), len: open[1].length }
      continue
    }
    outsideCode.push(stripInlineCodeSpans(line))
  }

  return fence !== null || hasUnclosedHtmlHidingContext(outsideCode.join('\n'))
}

export function appendProvenanceStamp(
  content: string,
  provenance: ResolvedProvenance,
  options?: { format?: ProvenanceFormat },
): string {
  const format = options?.format ?? 'text'
  const stamp = formatProvenanceStamp(provenance, format)

  if (!stamp) return content
  const trimmed = content.trimEnd()

  if (!trimmed) return stamp
  if (format === 'html') return appendHtmlProvenanceStamp(content, trimmed, stamp)
  if (format === 'markdown' && hasUnclosedMarkdownContext(trimmed)) {
    throw new AppError(
      422,
      'unsafe_markdown_provenance_context',
      'Markdown body contains an unclosed HTML comment, hidden tag, or code fence that would conceal the provenance stamp',
    )
  }

  return appendProvenanceBlock(content, stamp)
}
