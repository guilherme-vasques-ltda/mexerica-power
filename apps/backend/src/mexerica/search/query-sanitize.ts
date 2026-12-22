// Original clean-room implementation for Mexerica (MEP-898).
import { createHash } from 'node:crypto'

import { AppError } from '@/lib/errors'

import type { MessageSearchArchivedFilter, MessageSearchMatchFilter } from './types'

export const MAX_QUERY_CHARS = 200
export const MAX_QUERY_TOKENS = 12
export const MAX_CURSOR_LENGTH = 256
export const MAX_CURSOR_OFFSET = 200

export type ParsedSearchQuery = {
  normalized: string
  tokens: string[]
  mongoSearch: string
  tooShort: boolean
}

function isControlChar(code: number): boolean {
  return (code >= 0 && code <= 0x1f) || (code >= 0x7f && code <= 0x9f)
}

function isCjkCodePoint(code: number): boolean {
  return (
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x3040 && code <= 0x30ff) ||
    (code >= 0xac00 && code <= 0xd7af)
  )
}

function stripControlAndQuotes(raw: string): string {
  const sliced = raw.slice(0, MAX_QUERY_CHARS).normalize('NFC')
  let out = ''
  let lastWasSpace = true

  for (let i = 0; i < sliced.length; i += 1) {
    const code = sliced.charCodeAt(i)
    const ch = sliced.charAt(i)

    if (
      isControlChar(code) ||
      ch === '"' ||
      ch === ' ' ||
      ch === '\t' ||
      ch === '\n' ||
      ch === '\r'
    ) {
      if (!lastWasSpace) {
        out += ' '
        lastWasSpace = true
      }
      continue
    }
    out += ch
    lastWasSpace = false
  }

  return out.trim()
}

function sanitizeToken(raw: string): string {
  let start = 0

  while (start < raw.length && (raw[start] === '-' || raw[start] === '+')) {
    start += 1
  }

  return raw.slice(start)
}

function hasCjkChar(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    if (isCjkCodePoint(text.charCodeAt(i))) return true
  }

  return false
}

export function parseSearchQuery(raw: string): ParsedSearchQuery {
  const normalized = stripControlAndQuotes(raw)

  if (!normalized) {
    return { normalized: '', tokens: [], mongoSearch: '', tooShort: true }
  }

  const seen = new Set<string>()
  const tokens: string[] = []

  for (const part of normalized.split(' ')) {
    const token = sanitizeToken(part)

    if (!token) continue
    const key = token.toLowerCase()

    if (seen.has(key)) continue
    seen.add(key)
    tokens.push(token)
    if (tokens.length >= MAX_QUERY_TOKENS) break
  }

  if (tokens.length === 0) {
    return { normalized, tokens: [], mongoSearch: '', tooShort: true }
  }

  const totalChars = tokens.reduce((sum, token) => sum + token.length, 0)
  const tooShort = totalChars < 2 && !hasCjkChar(normalized)

  return {
    normalized,
    tokens,
    mongoSearch: tokens.join(' '),
    tooShort,
  }
}

export function querySignature(params: {
  normalized: string
  match: MessageSearchMatchFilter
  archived: MessageSearchArchivedFilter
  ownerId?: string
  inFiles?: boolean
}): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        params.normalized,
        params.match,
        params.archived,
        params.ownerId ?? '',
        ...(params.inFiles ? ['files'] : []),
      ]),
    )
    .digest('hex')
    .slice(0, 16)
}

export function encodeSearchCursor(offset: number, qh: string): string {
  return Buffer.from(JSON.stringify({ offset, qh }), 'utf8').toString('base64url')
}

export function decodeSearchCursor(cursor: string, expectedQh: string): number {
  if (cursor.length === 0 || cursor.length > MAX_CURSOR_LENGTH) {
    throw new AppError(400, 'invalid_request', 'Invalid search cursor')
  }

  let parsed: unknown

  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'))
  } catch {
    throw new AppError(400, 'invalid_request', 'Invalid search cursor')
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new AppError(400, 'invalid_request', 'Invalid search cursor')
  }

  const { offset, qh } = parsed as { offset?: unknown; qh?: unknown }

  if (
    typeof offset !== 'number' ||
    !Number.isInteger(offset) ||
    offset < 0 ||
    offset > MAX_CURSOR_OFFSET ||
    qh !== expectedQh
  ) {
    throw new AppError(400, 'invalid_request', 'Invalid search cursor')
  }

  return offset
}
