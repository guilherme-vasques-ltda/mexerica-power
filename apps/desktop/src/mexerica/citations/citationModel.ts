// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Inspired by pingdotgg/t3code reviewCommentFormat (MIT License).

export type CitationSource =
  | {
      kind: 'file'
      filePath: string
      startLine?: number
      endLine?: number
      section?: string
      language?: string
    }
  | {
      kind: 'diff'
      filePath: string
      startLine: number
      endLine: number
      side?: 'old' | 'new' | 'unified'
      language?: string
    }
  | {
      kind: 'plan'
      planTitle: string
      section?: string
    }

export type CitationItem = {
  id: string
  source: CitationSource
  excerpt: string
  comment?: string
  createdAt: number
}

export type CitationInput = {
  source: CitationSource
  excerpt: string
  comment?: string
}

export const CITATION_MAX_CHARS = 600
export const CITATION_MAX_LINES = 20
export const CITATION_MAX_COMMENT_CHARS = 500

let nextFallbackId = 1

function createCitationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }

  return `cit-${Date.now()}-${nextFallbackId++}`
}

/** Ensures positive integers >= 1 and startLine <= endLine, swapping if reversed. */
export function normalizeLineRange(
  startLine: number,
  endLine: number,
): { startLine: number; endLine: number } {
  const s = Number.isFinite(startLine) ? Math.max(1, Math.floor(startLine)) : 1
  const e = Number.isFinite(endLine) ? Math.max(1, Math.floor(endLine)) : s

  return s <= e ? { startLine: s, endLine: e } : { startLine: e, endLine: s }
}

/**
 * Truncates text to at most `maxChars` UTF-16 code units and `maxLines` lines,
 * appending an ellipsis marker when truncated and never splitting a UTF-16 surrogate pair.
 */
export function truncateSurrogateSafe(
  text: string,
  maxChars: number = CITATION_MAX_CHARS,
  maxLines: number = CITATION_MAX_LINES,
): string {
  if (!text) return ''
  const limitChars = Math.max(0, Math.floor(maxChars))
  let truncated = false
  let value = text

  if (maxLines > 0) {
    const lines = value.split('\n')

    if (lines.length > maxLines) {
      value = lines.slice(0, maxLines).join('\n')
      truncated = true
    }
  }

  if (value.length > limitChars) {
    let end = limitChars

    if (end > 0) {
      const prev = value.charCodeAt(end - 1)
      const next = value.charCodeAt(end)

      // High surrogate at cut boundary followed by low surrogate: step back one unit.
      if (prev >= 0xd800 && prev <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) {
        end -= 1
      }
    }
    value = value.slice(0, end)
    truncated = true
  }

  return truncated ? `${value}…` : value
}

/** Normalizes CRLF/CR to LF, strips ASCII control chars except \n and \t, and trims outer blank lines. */
export function sanitizeCitationText(raw: string): string {
  const normalized = raw
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex -- intentionally strips control chars except \t and \n
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
  const lines = normalized.split('\n')
  let start = 0
  let end = lines.length

  while (start < end && lines[start].trim() === '') start += 1
  while (end > start && lines[end - 1].trim() === '') end -= 1

  return lines.slice(start, end).join('\n')
}

export function sanitizeCitationComment(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined
  const cleaned = sanitizeCitationText(raw).trim()

  if (!cleaned) return undefined

  return truncateSurrogateSafe(cleaned, CITATION_MAX_COMMENT_CHARS, 10)
}

function normalizeSource(source: CitationSource): CitationSource {
  if (source.kind === 'plan') {
    const planTitle = sanitizeCitationText(source.planTitle).trim() || 'Plan'
    const section = source.section ? sanitizeCitationText(source.section).trim() : undefined

    return section ? { kind: 'plan', planTitle, section } : { kind: 'plan', planTitle }
  }
  const filePath = sanitizeCitationText(source.filePath).trim()

  if (source.kind === 'diff') {
    const { startLine, endLine } = normalizeLineRange(source.startLine, source.endLine)

    return {
      kind: 'diff',
      filePath,
      startLine,
      endLine,
      ...(source.side ? { side: source.side } : {}),
      ...(source.language ? { language: source.language } : {}),
    }
  }

  const section = source.section ? sanitizeCitationText(source.section).trim() : undefined

  if (source.startLine !== undefined && source.endLine !== undefined) {
    const { startLine, endLine } = normalizeLineRange(source.startLine, source.endLine)

    return {
      kind: 'file',
      filePath,
      startLine,
      endLine,
      ...(section ? { section } : {}),
      ...(source.language ? { language: source.language } : {}),
    }
  }

  return {
    kind: 'file',
    filePath,
    ...(section ? { section } : {}),
    ...(source.language ? { language: source.language } : {}),
  }
}

export function createCitationItem(
  input: CitationInput,
  id?: string,
  now: number = Date.now(),
): CitationItem | null {
  const sanitized = sanitizeCitationText(input.excerpt)

  if (!sanitized.trim()) return null
  const excerpt = truncateSurrogateSafe(sanitized, CITATION_MAX_CHARS, CITATION_MAX_LINES)
  const comment = sanitizeCitationComment(input.comment)
  const source = normalizeSource(input.source)

  return {
    id: id ?? createCitationId(),
    source,
    excerpt,
    ...(comment !== undefined ? { comment } : {}),
    createdAt: now,
  }
}

export function citationIdentityKey(source: CitationSource, excerpt: string): string {
  if (source.kind === 'plan') {
    return `plan|${source.planTitle}|${source.section ?? ''}|${excerpt}`
  }
  const rangePart =
    source.startLine !== undefined && source.endLine !== undefined
      ? `${source.startLine}-${source.endLine}`
      : source.kind === 'file'
        ? (source.section ?? '')
        : ''

  return `${source.kind}|${source.filePath}|${rangePart}|${source.kind === 'diff' ? (source.side ?? '') : ''}|${excerpt}`
}

export function formatCitationLabel(source: CitationSource): string {
  if (source.kind === 'plan') {
    return source.section ? `${source.planTitle} — ${source.section}` : source.planTitle
  }
  if (source.startLine !== undefined && source.endLine !== undefined) {
    const range =
      source.startLine === source.endLine
        ? `L${source.startLine}`
        : `L${source.startLine}-L${source.endLine}`

    return `${source.filePath}:${range}`
  }

  return source.kind === 'file' && source.section
    ? `${source.filePath} — ${source.section}`
    : source.filePath
}

/** Deterministic plain-text fallback serialization (MEP-1096 pattern). */
export function formatCitationPlainText(item: CitationItem): string {
  const label = formatCitationLabel(item.source)
  const header =
    item.source.kind === 'plan'
      ? `> [Plan] ${label}`
      : item.source.kind === 'diff'
        ? `> [Diff] \`${label}\``
        : `> \`${label}\``
  const excerptLines = item.excerpt.split('\n').map((line) => (line ? `> ${line}` : '>'))
  const block = [header, ...excerptLines].join('\n')

  if (item.comment && item.comment.trim()) {
    return `${block}\nComment: ${item.comment.trim()}`
  }

  return block
}

export function composeMessageWithCitations(
  citations: readonly CitationItem[],
  userText: string,
): string {
  if (citations.length === 0) return userText
  const formatted = citations.map(formatCitationPlainText).join('\n\n')
  const trimmed = userText.trim()

  // Append citations after user text so @mention offsets and leading /slash commands stay intact.
  return trimmed ? `${trimmed}\n\n${formatted}` : formatted
}
