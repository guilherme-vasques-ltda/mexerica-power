// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { normalizeExtractedText } from './normalize'

import type { DocKind, DocSegment, DocStatus, ExtractedDocument } from './types'

const REPLACEMENT_CHAR = '\uFFFD'
const LETTER_OR_DIGIT_RE = /[\p{L}\p{N}]/u
const COMMON_SYMBOL_RE = /[\s.,;:!?'"()[\]{}<>/\\|@#$%^&*_+=~`\-–—•·°ºª€£¥¢§]/u

function isPrivateUseCodePoint(cp: number): boolean {
  return (
    (cp >= 0xe000 && cp <= 0xf8ff) ||
    (cp >= 0xf0000 && cp <= 0xffffd) ||
    (cp >= 0x100000 && cp <= 0x10fffd)
  )
}

export type GarbledCheck = {
  garbled: boolean
  reason?: string
}

export function detectGarbledText(text: string): GarbledCheck {
  const nonWs = Array.from(text).filter((ch) => !/\s/u.test(ch))

  if (nonWs.length === 0) return { garbled: false }
  let replacements = 0
  let privateUse = 0
  let recognizable = 0
  let weird = 0

  for (const ch of nonWs) {
    const cp = ch.codePointAt(0) ?? 0

    if (ch === REPLACEMENT_CHAR) {
      replacements++
    } else if (isPrivateUseCodePoint(cp)) {
      privateUse++
    } else if (LETTER_OR_DIGIT_RE.test(ch) || COMMON_SYMBOL_RE.test(ch)) {
      recognizable++
    } else {
      weird++
    }
  }

  const total = nonWs.length

  if (replacements / total > 0.08 || (replacements >= 3 && replacements / total > 0.03)) {
    return { garbled: true, reason: 'high replacement character ratio' }
  }
  if (privateUse / total > 0.15) {
    return { garbled: true, reason: 'private-use glyph indices without Unicode mapping' }
  }
  if (total >= 20 && recognizable / total < 0.4 && weird / total > 0.35) {
    return { garbled: true, reason: 'unreadable symbol ratio' }
  }
  if (total >= 20 && recognizable / total < 0.15) {
    return { garbled: true, reason: 'insufficient recognizable text characters' }
  }

  return { garbled: false }
}

export function finalizeDocument(args: {
  kind: DocKind
  segments: DocSegment[]
  truncated?: boolean
  partialReason?: string
  emptyNote?: string
  maxChars?: number
}): ExtractedDocument {
  const maxChars = args.maxChars ?? 1_000_000
  const normalized: DocSegment[] = []
  let totalChars = 0
  let truncated = Boolean(args.truncated)

  for (const seg of args.segments) {
    const clean = normalizeExtractedText(seg.text)

    if (!clean) continue
    if (totalChars >= maxChars) {
      truncated = true
      break
    }
    const remaining = maxChars - totalChars
    const text = clean.length > remaining ? clean.slice(0, remaining) : clean

    if (clean.length > remaining) truncated = true
    normalized.push({
      index: normalized.length + 1,
      label: seg.label,
      text,
      charCount: text.length,
    })
    totalChars += text.length
  }

  if (normalized.length === 0) {
    return {
      kind: args.kind,
      status: 'empty',
      note:
        args.emptyNote ??
        'No extractable text was found in this document. Do not guess its contents.',
      segments: [],
      totalChars: 0,
      truncated: false,
    }
  }

  const combinedSample = normalized
    .slice(0, 8)
    .map((seg) => seg.text)
    .join('\n')
  const garbled = detectGarbledText(combinedSample)

  if (garbled.garbled) {
    return {
      kind: args.kind,
      status: 'garbled',
      note: `Extracted text appears corrupted (${garbled.reason ?? 'unmapped glyphs'}). Do not guess its contents.`,
      segments: [],
      totalChars: 0,
      truncated: false,
    }
  }

  let status: DocStatus = 'ok'
  const notes: string[] = []

  if (args.partialReason) {
    status = 'partial'
    notes.push(args.partialReason)
  }
  if (truncated) {
    status = 'partial'
    notes.push('Output was truncated at the extraction limit.')
  }

  return {
    kind: args.kind,
    status,
    note: notes.join(' '),
    segments: normalized,
    totalChars,
    truncated,
  }
}
