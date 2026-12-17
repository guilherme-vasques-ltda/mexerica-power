// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export const MAX_QUOTE_TEXT_CHARS = 500

const MAX_PART_SEARCH_CHARS = 50_000
// eslint-disable-next-line no-control-regex -- intentionally stripping ASCII control bytes
const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g

/** Normalizes and bounds a quoted excerpt to a safe codepoint length. */
export function sanitizeQuoteText(raw: string, maxChars = MAX_QUOTE_TEXT_CHARS): string {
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

  if (codepoints.length <= maxChars) return cleaned
  if (maxChars <= 1) return codepoints.slice(0, maxChars).join('')

  return `${codepoints
    .slice(0, maxChars - 1)
    .join('')
    .trimEnd()}…`
}

function collectToolStrings(value: unknown, out: string[], budget: { left: number }) {
  if (budget.left <= 0 || value == null) return
  if (typeof value === 'string') {
    const slice = value.slice(0, budget.left)

    out.push(slice)
    budget.left -= slice.length

    return
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      if (budget.left <= 0) break
      collectToolStrings(item, out, budget)
    }

    return
  }
  if (typeof value === 'object') {
    for (const entry of Object.values(value as Record<string, unknown>)) {
      if (budget.left <= 0) break
      collectToolStrings(entry, out, budget)
    }
  }
}

function collectAttachmentNames(record: Record<string, unknown>, out: string[]) {
  if (!Array.isArray(record.files)) return
  for (const file of record.files) {
    if (
      file &&
      typeof file === 'object' &&
      typeof (file as { fileName?: unknown }).fileName === 'string'
    ) {
      out.push((file as { fileName: string }).fileName)
    }
  }
}

/** Collects visible text from stored message parts for adherence verification. */
export function extractMessageSearchText(parts: readonly unknown[] | undefined): string {
  if (!parts?.length) return ''
  const chunks: string[] = []
  const budget = { left: MAX_PART_SEARCH_CHARS }

  for (const part of parts) {
    if (budget.left <= 0 || !part || typeof part !== 'object') continue
    const record = part as Record<string, unknown>
    const type = typeof record.type === 'string' ? record.type : ''

    if (type === 'text' && typeof record.text === 'string') {
      const slice = record.text.slice(0, budget.left)

      chunks.push(slice)
      budget.left -= slice.length
    } else if (
      type === 'transfer-upload' ||
      type === 'transfer-download' ||
      type === 'data-attachment'
    ) {
      collectAttachmentNames(record, chunks)
    } else if (type === 'tool' || type.startsWith('tool-')) {
      collectToolStrings(record.input, chunks, budget)
      collectToolStrings(record.output, chunks, budget)
    }
  }

  return chunks.join('\n')
}

function stripMarkdownLinkTargets(value: string): string {
  let out = ''
  let cursor = 0

  while (cursor < value.length) {
    const open = value.indexOf('[', cursor)

    if (open === -1) {
      out += value.slice(cursor)
      break
    }
    const close = value.indexOf(']', open + 1)

    if (close === -1 || value[close + 1] !== '(') {
      out += value.slice(cursor, open + 1)
      cursor = open + 1
      continue
    }
    const endParen = value.indexOf(')', close + 2)

    if (endParen === -1) {
      out += value.slice(cursor, open + 1)
      cursor = open + 1
      continue
    }
    out += value.slice(cursor, open) + value.slice(open + 1, close)
    cursor = endParen + 1
  }

  return out
}

function normalizeForAdherence(value: string): { spaced: string; compact: string } {
  const withoutLinks = stripMarkdownLinkTargets(value)
  const stripped = withoutLinks.replace(/[`*_~#>|]/g, ' ').toLowerCase()
  const spaced = stripped.replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

  return { spaced, compact: spaced.replace(/ /g, '') }
}

/**
 * Verifies that a client-supplied excerpt genuinely matches the stored message
 * content, blocking fabricated quotes in persisted history.
 */
export function isQuoteAdherentToOriginal(
  claimedText: string,
  originalParts: readonly unknown[] | undefined,
): boolean {
  let candidateRaw = claimedText.trim()

  while (candidateRaw.endsWith('…')) candidateRaw = candidateRaw.slice(0, -1)
  candidateRaw = candidateRaw.trim()

  if (!candidateRaw) return false
  const originalRaw = extractMessageSearchText(originalParts)

  if (!originalRaw) return false

  const orig = normalizeForAdherence(originalRaw)
  const pieces = candidateRaw
    .split(/[\r\n\t]+/)
    .map((piece) => ({ raw: piece.trim(), compact: normalizeForAdherence(piece).compact }))
    .filter((piece) => piece.raw.length > 0)

  if (pieces.length === 0) return false
  if (pieces.every((piece) => !piece.compact)) {
    return originalRaw.toLowerCase().includes(candidateRaw.toLowerCase())
  }
  if (!orig.compact) return false

  let searchFrom = 0

  for (const piece of pieces) {
    if (!piece.compact) continue
    const found = orig.compact.indexOf(piece.compact, searchFrom)

    // Require strict contiguity from the second non-empty piece onward so line
    // breaks cannot bridge across omitted words such as negations.
    if (found === -1 || (searchFrom > 0 && found !== searchFrom)) return false
    searchFrom = found + piece.compact.length
  }

  return true
}
