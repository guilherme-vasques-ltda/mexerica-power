// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Pure formatting, sanitization, escaping and anti-spoofing idempotent stamping (MEP-900).
import { randomBytes } from 'node:crypto'

import { marked } from 'marked'

import { stripPromptControlChars } from '@/lib/agent/prompt-text'
import { AppError } from '@/lib/errors'

import { hasUnclosedHtmlHidingContext, isHtmlProbeVisible } from './connector-provenance-html'

import type { Token, Tokens } from 'marked'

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

export const PROVENANCE_HTML_FOOTER_STYLE =
  'display:block !important;visibility:visible !important;opacity:1 !important;position:static !important;font-family:ui-sans-serif,system-ui,-apple-system,sans-serif !important;font-size:12px !important;line-height:1.4 !important;letter-spacing:normal !important;word-spacing:normal !important;white-space:normal !important;color:#111827 !important;-webkit-text-fill-color:currentcolor !important;text-decoration:none !important;background-color:#ffffff !important;filter:none !important;clip:auto !important;clip-path:none !important;transform:none !important;max-height:none !important;overflow:visible !important'

export function formatProvenanceStamp(
  provenance: ResolvedProvenance,
  format: ProvenanceFormat = 'text',
): string | null {
  const plain = formatProvenanceLine(provenance)

  if (!plain) return null
  if (format === 'html') {
    return `<p data-mexerica-provenance="v1" style="${PROVENANCE_HTML_FOOTER_STYLE}">${escapeProvenanceHtml(plain)}</p>`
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

function newFooterProbe(): string {
  return `MEXERICA_PROVENANCE_PROBE_${randomBytes(8).toString('hex')}`
}

function appendHtmlProvenanceStamp(content: string, trimmed: string, stamp: string): string {
  const tailMatch = HTML_CLOSING_TAIL.exec(trimmed)
  const bodyPart = tailMatch ? trimmed.slice(0, tailMatch.index).trimEnd() : trimmed
  const tail = tailMatch ? tailMatch[0] : ''
  const alreadyStamped =
    bodyPart.endsWith(stamp) &&
    (bodyPart.length === stamp.length || bodyPart[bodyPart.length - stamp.length - 1] === '\n')
  const bodyToCheck = alreadyStamped ? bodyPart.slice(0, -stamp.length).trimEnd() : bodyPart
  const probe = newFooterProbe()
  const probedHtml = `${bodyToCheck}\n<p data-mexerica-provenance="v1" data-mexerica-probe="${probe}" style="${PROVENANCE_HTML_FOOTER_STYLE}">${probe}</p>${tail}`

  if (
    hasUnclosedHtmlHidingContext(bodyToCheck) ||
    !isHtmlProbeVisible(
      probedHtml,
      `p[data-mexerica-provenance="v1"][data-mexerica-probe="${probe}"]`,
      probe,
      { uniqueElement: true },
    )
  ) {
    throw new AppError(
      422,
      'unsafe_html_provenance_context',
      'HTML body contains an unclosed comment or hidden container that would conceal the provenance stamp',
    )
  }
  if (alreadyStamped) return content

  return `${bodyPart}\n${stamp}${tail}`
}

function collectNestedCells(cells: readonly { tokens?: Token[] }[], out: string[]): void {
  for (const cell of cells) {
    if (Array.isArray(cell.tokens)) collectMarkdownNonCodeText(cell.tokens, out)
  }
}

function collectMarkdownNonCodeText(tokens: readonly Token[], out: string[]): void {
  for (const token of tokens) {
    if (token.type === 'code' || token.type === 'codespan') continue
    if (token.type === 'html') {
      out.push(token.raw)
      continue
    }
    if ('tokens' in token && Array.isArray(token.tokens) && token.tokens.length > 0) {
      collectMarkdownNonCodeText(token.tokens, out)
      continue
    }
    if (token.type === 'text') out.push(token.raw)
    if ('items' in token && Array.isArray(token.items)) {
      collectNestedCells(token.items as { tokens?: Token[] }[], out)
    }
    if (token.type === 'table') {
      const table = token as Tokens.Table

      collectNestedCells(table.header, out)
      for (const row of table.rows) collectNestedCells(row, out)
    }
  }
}

export function hasUnclosedMarkdownContext(markdown: string): boolean {
  const probe = newFooterProbe()
  const probedMd = `${markdown}\n\n${probe}`
  const probed = marked.lexer(probedMd)
  const last = probed.at(-1) as Tokens.Paragraph | undefined

  if (
    last?.type !== 'paragraph' ||
    last.text.trim() !== probe ||
    !Array.isArray(last.tokens) ||
    last.tokens.length !== 1 ||
    last.tokens[0]?.type !== 'text'
  ) {
    return true
  }
  const renderedProbed = marked.parse(probedMd, { async: false })

  if (
    hasUnclosedHtmlHidingContext(renderedProbed) ||
    !isHtmlProbeVisible(renderedProbed, 'p', probe)
  ) {
    return true
  }
  const nonCodeText: string[] = []

  collectMarkdownNonCodeText(marked.lexer(markdown), nonCodeText)

  return nonCodeText.length > 0 && hasUnclosedHtmlHidingContext(nonCodeText.join('\n'))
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
