import { stripPromptControlChars } from '@/lib/agent/prompt-text'

export function sanitizePromptValue(value: string): string {
  return stripPromptControlChars(value)
    .replace(/\p{Cf}/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
    .replaceAll('<', '&lt;')
}

export function escapeXmlAttr(value: string): string {
  return sanitizePromptValue(value).replaceAll('"', '&quot;').replaceAll('>', '&gt;')
}

export function compareCodePoints(a: string, b: string): number {
  if (a === b) return 0

  return a < b ? -1 : 1
}

function utf8Width(codePoint: number): number {
  if (codePoint <= 0x7f) return 1
  if (codePoint <= 0x7ff) return 2
  if (codePoint <= 0xffff) return 3

  return 4
}

/** Truncates UTF-8 text cleanly at a Unicode code-point boundary within maxBytes. */
export function truncateUtf8Safe(text: string, maxBytes: number): string {
  if (maxBytes <= 0) return ''
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return text

  let bytes = 0
  let end = 0

  for (const ch of text) {
    const width = utf8Width(ch.codePointAt(0) ?? 0)

    if (bytes + width > maxBytes) break
    bytes += width
    end += ch.length
  }

  return text.slice(0, end)
}
