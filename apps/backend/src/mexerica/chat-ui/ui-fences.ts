import {
  MAX_BLOCK_BYTES,
  MAX_BLOCKS_PER_MESSAGE,
  MAX_FALLBACK_LENGTH,
  fallbackOf,
  parseBlock,
  utf8ByteLength,
} from '@mexerica/chat-ui'

import { toolNameOf } from '@/lib/agent/db/transcript-tool-output'

export type SanitizeUiFencesOptions = {
  allowedIds?: readonly string[]
  maxBlocks?: number
  usedBlocks?: { count: number }
}

type ParsedFence = {
  markerChar: '`' | '~'
  markerLength: number
  indent: string
  language: string
  startLine: number
  endLine: number
  body: string
}

function parseOpeningFence(
  line: string,
): { indent: string; markerChar: '`' | '~'; markerLength: number; info: string } | null {
  let i = 0

  while (i < line.length && i < 3 && line[i] === ' ') i += 1
  const markerChar = line[i]

  if (markerChar !== '`' && markerChar !== '~') return null
  const start = i

  while (i < line.length && line[i] === markerChar) i += 1
  const markerLength = i - start

  if (markerLength < 3) return null
  const info = line.slice(i).trim()

  if (markerChar === '`' && info.includes('`')) return null

  return { indent: line.slice(0, start), markerChar, markerLength, info }
}

function isClosingFence(line: string, markerChar: '`' | '~', markerLength: number): boolean {
  let i = 0

  while (i < line.length && i < 3 && line[i] === ' ') i += 1
  const start = i

  while (i < line.length && line[i] === markerChar) i += 1
  if (i - start < markerLength) return false

  return line.slice(i).trim().length === 0
}

function findFences(lines: readonly string[]): ParsedFence[] {
  const fences: ParsedFence[] = []
  let i = 0

  while (i < lines.length) {
    const open = parseOpeningFence(lines[i] ?? '')

    if (!open) {
      i += 1
      continue
    }
    const language = (open.info.split(/\s+/u)[0] ?? '').toLowerCase()
    let end = i + 1

    while (
      end < lines.length &&
      !isClosingFence(lines[end] ?? '', open.markerChar, open.markerLength)
    ) {
      end += 1
    }
    if (end < lines.length) {
      fences.push({
        markerChar: open.markerChar,
        markerLength: open.markerLength,
        indent: open.indent,
        language,
        startLine: i,
        endLine: end,
        body: lines.slice(i + 1, end).join('\n'),
      })
      i = end + 1
    } else {
      i += 1
    }
  }

  return fences
}

function extractRawFallback(body: string): string | null {
  if (utf8ByteLength(body) > MAX_BLOCK_BYTES) return null
  let parsed: unknown

  try {
    parsed = JSON.parse(body)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const candidate = (parsed as { fallback?: unknown }).fallback

  if (
    typeof candidate === 'string' &&
    candidate.trim().length > 0 &&
    candidate.length <= MAX_FALLBACK_LENGTH
  ) {
    return candidate
  }

  return null
}

function resolveUiFence(
  fence: ParsedFence,
  usedBlocks: { count: number },
  maxBlocks: number,
  allowedIds?: readonly string[],
): string {
  const parsed = parseBlock(fence.body, allowedIds ? { allowedIds } : undefined)

  if (parsed.ok) {
    const fallback = fallbackOf(parsed.block)

    if (usedBlocks.count < maxBlocks) {
      usedBlocks.count += 1
      const marker = fence.markerChar.repeat(fence.markerLength)
      const normalized = JSON.stringify({ ...parsed.block, fallback })

      return `${fence.indent}${marker}mexerica-ui\n${normalized}\n${fence.indent}${marker}`
    }

    return fallback
  }

  // If valid in the full catalog (only rejected because the client did not announce it),
  // use the catalog's own fallback Markdown.
  if (allowedIds) {
    const anyParsed = parseBlock(fence.body)

    if (anyParsed.ok) return fallbackOf(anyParsed.block)
  }

  const rawFallback = extractRawFallback(fence.body)

  if (rawFallback) return rawFallback

  const marker = fence.markerChar.repeat(fence.markerLength)

  return `${fence.indent}${marker}json\n${fence.body}\n${fence.indent}${marker}`
}

/**
 * Validates every ```` ```mexerica-ui ```` fence in an assistant reply before persistence:
 * - valid block within the per-message limit → canonical JSON with guaranteed `fallback`;
 * - block above the limit or not announced by the client → replaced by its `fallback` Markdown;
 * - invalid block → replaced by `fallback` when present, or downgraded to a plain `json` fence.
 */
export function sanitizeUiFencesInText(text: string, options?: SanitizeUiFencesOptions): string {
  if (!text.toLowerCase().includes('mexerica-ui')) return text
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/u)
  const uiFences = findFences(lines).filter((fence) => fence.language === 'mexerica-ui')

  if (uiFences.length === 0) return text

  const maxBlocks = options?.maxBlocks ?? MAX_BLOCKS_PER_MESSAGE
  const usedBlocks = options?.usedBlocks ?? { count: 0 }
  const out: string[] = []
  let cursor = 0

  for (const fence of uiFences) {
    if (fence.startLine > cursor) {
      out.push(lines.slice(cursor, fence.startLine).join(eol))
    }
    out.push(resolveUiFence(fence, usedBlocks, maxBlocks, options?.allowedIds))
    cursor = fence.endLine + 1
  }
  if (cursor < lines.length) {
    out.push(lines.slice(cursor).join(eol))
  }

  return out.join(eol)
}

function countRenderUiToolParts(parts: readonly unknown[]): number {
  let count = 0

  for (const part of parts) {
    if (!part || typeof part !== 'object') continue
    const record = part as Record<string, unknown>

    if (toolNameOf(record) !== 'render_ui') continue
    if (record.state === 'output-error' || record.state === 'output-denied') continue
    count += 1
  }

  return count
}

/**
 * Validates `mexerica-ui` fences across all text parts of an assistant message,
 * counting existing `render_ui` tool parts toward the 10-block-per-message limit.
 */
export function sanitizeAssistantUiParts(
  parts: unknown[],
  options?: Omit<SanitizeUiFencesOptions, 'usedBlocks'>,
): unknown[] {
  const usedBlocks = { count: countRenderUiToolParts(parts) }

  return parts.map((part) => {
    if (!part || typeof part !== 'object') return part
    const record = part as Record<string, unknown>

    if (record.type !== 'text' || typeof record.text !== 'string') return part
    const nextText = sanitizeUiFencesInText(record.text, { ...options, usedBlocks })

    if (nextText === record.text) return part

    return { ...record, text: nextText }
  })
}
