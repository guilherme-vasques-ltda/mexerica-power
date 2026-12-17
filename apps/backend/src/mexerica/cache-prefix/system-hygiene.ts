import { createHash } from 'node:crypto'

import { stripPromptControlChars } from '@/lib/agent/prompt-text'

import type { VolatileStateInput } from './types'

export const MAX_VOLATILE_BLOCKS = 32
export const MAX_EXTRACTED_TURN_NOTES = 32

const PROTECTED_BRAND_BLOCKS =
  /(<nuphos_instructions>[\s\S]*?<\/nuphos_instructions>|<nuphos_bot_identity>[\s\S]*?<\/nuphos_bot_identity>)/gu
const CLIENT_TIME_BLOCK = /<mexerica_client_time>([\s\S]*?)<\/mexerica_client_time>/gu
const TURN_STATE_BLOCK = /<mexerica_turn_state>([\s\S]*?)<\/mexerica_turn_state>/gu
const TIMEZONE_TAG = /<timezone>([^<\n]+)<\/timezone>/gu
const CURRENT_DATE_TAG = /<current_date>([^<\n]+)<\/current_date>/gu
const CURRENT_TIME_TAG = /<current_time>([^<\n]+)<\/current_time>/gu

export type SystemHygieneResult = {
  readonly staticSystem: string
  readonly extractedState: VolatileStateInput
  readonly volatileBlocksMoved: number
  readonly overflowed: boolean
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

export function shortHash(value: string): string {
  return sha256Hex(value).slice(0, 16)
}

function normalizeNewlines(value: string): string {
  return value.replaceAll('\r\n', '\n').replaceAll('\r', '\n')
}

function sanitizeMultilineStructure(raw: string): string {
  return normalizeNewlines(raw)
    .split('\n')
    .map((line) => stripPromptControlChars(line))
    .join('\n')
    .replaceAll('</mexerica_turn_state>', '&lt;/mexerica_turn_state>')
    .trim()
}

type ExtractionBuffer = {
  timeZone?: string
  clientDate?: string
  clientTime?: string
  rawTurnStateBlocks: string[]
  moved: number
  maxBlocks: number
  overflowed: boolean
}

function extractClientTimeBlock(inner: string, state: ExtractionBuffer): string {
  let cleaned = inner.replace(TIMEZONE_TAG, (_m, val: string) => {
    const trimmed = val.trim()

    if (trimmed) state.timeZone = trimmed

    return ''
  })

  cleaned = cleaned.replace(CURRENT_DATE_TAG, (_m, val: string) => {
    const trimmed = val.trim()

    if (trimmed) state.clientDate = trimmed

    return ''
  })

  cleaned = cleaned.replace(CURRENT_TIME_TAG, (_m, val: string) => {
    const trimmed = val.trim()

    if (trimmed) state.clientTime = trimmed

    return ''
  })

  // Preserve any static instructional lines (e.g., clientTimeBlock's guidance) in system.
  return cleaned
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n')
}

function stripSegmentVolatileBlocks(segment: string, state: ExtractionBuffer): string {
  const normalized = normalizeNewlines(segment)
  let cleaned = normalized.replace(CLIENT_TIME_BLOCK, (match, inner: string) => {
    if (state.moved >= state.maxBlocks) {
      state.overflowed = true

      return match
    }
    state.moved++

    return extractClientTimeBlock(inner, state)
  })

  cleaned = cleaned.replace(TURN_STATE_BLOCK, (match, inner: string) => {
    if (state.moved >= state.maxBlocks) {
      state.overflowed = true

      return match
    }
    state.moved++
    const preserved = sanitizeMultilineStructure(inner)

    if (preserved) {
      if (state.rawTurnStateBlocks.length >= MAX_EXTRACTED_TURN_NOTES) {
        state.overflowed = true

        return match
      }
      state.rawTurnStateBlocks.push(preserved)
    }

    return ''
  })

  return cleaned.replace(/\n{3,}/gu, '\n\n')
}

function joinPreservingProtectedEdges(parts: readonly string[]): string {
  const trimmed: { text: string; protectedBlock: boolean }[] = []

  for (let index = 0; index < parts.length; index++) {
    const part = parts[index] ?? ''

    if (index % 2 === 1) {
      trimmed.push({ text: part, protectedBlock: true })
      continue
    }
    const prevProtected = index > 0 && index - 1 < parts.length
    const nextProtected = index + 1 < parts.length

    if (part.trim().length === 0) {
      if (prevProtected && nextProtected && part.includes('\n')) {
        trimmed.push({ text: '\n\n', protectedBlock: false })
      }
      continue
    }
    trimmed.push({ text: part, protectedBlock: false })
  }

  if (trimmed.length === 0) return ''

  return trimmed
    .map((entry, idx) => {
      if (entry.protectedBlock) return entry.text
      let text = entry.text

      if (idx === 0) text = text.trimStart()
      if (idx === trimmed.length - 1) text = text.trimEnd()

      return text
    })
    .join('')
}

/**
 * Strips volatile fields from the system prompt while preserving static
 * instructions and leaving `<nuphos_instructions>` / `<nuphos_bot_identity>`
 * byte-for-byte untouched.
 */
export function stripVolatileSystemBlocks(
  systemText: string,
  maxBlocks = MAX_VOLATILE_BLOCKS,
): SystemHygieneResult {
  const state: ExtractionBuffer = {
    rawTurnStateBlocks: [],
    moved: 0,
    maxBlocks: Math.max(0, maxBlocks),
    overflowed: false,
  }
  const parts = systemText.split(PROTECTED_BRAND_BLOCKS).map((part, index) => {
    if (index % 2 === 1) return part

    return stripSegmentVolatileBlocks(part, state)
  })

  const staticSystem = joinPreservingProtectedEdges(parts)

  const extractedState: VolatileStateInput = {
    ...(state.timeZone ? { timeZone: state.timeZone } : {}),
    ...(state.clientDate ? { clientDate: state.clientDate } : {}),
    ...(state.clientTime ? { clientTime: state.clientTime } : {}),
    ...(state.rawTurnStateBlocks.length > 0
      ? { rawTurnStateBlocks: state.rawTurnStateBlocks }
      : {}),
  }

  return {
    staticSystem,
    extractedState,
    volatileBlocksMoved: state.moved,
    overflowed: state.overflowed,
  }
}

/** Normalizes, filters, joins and strips volatile blocks from static system segments. */
export function composeStaticSystem(segments: readonly string[]): SystemHygieneResult {
  const joined = segments
    .map((segment) => {
      if (PROTECTED_BRAND_BLOCKS.test(segment)) {
        PROTECTED_BRAND_BLOCKS.lastIndex = 0

        return segment
      }
      PROTECTED_BRAND_BLOCKS.lastIndex = 0

      return normalizeNewlines(segment).trim()
    })
    .filter((segment) => segment.trim().length > 0)
    .join('\n\n')

  if (!joined) {
    return {
      staticSystem: '',
      extractedState: {},
      volatileBlocksMoved: 0,
      overflowed: false,
    }
  }

  return stripVolatileSystemBlocks(joined)
}

function pickFields(source: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const out: Record<string, unknown> = {}

  for (const [key, value] of Object.entries(source)) {
    if (value !== undefined) out[key] = value
  }

  return out
}

/** Merges explicit dynamic state over any blocks stripped from a legacy system prompt. */
export function mergeVolatileState(
  extracted: VolatileStateInput,
  explicit: VolatileStateInput | undefined,
): VolatileStateInput | undefined {
  const mergedNotes = [...(extracted.turnNotes ?? []), ...(explicit?.turnNotes ?? [])]
  const mergedRawBlocks = [
    ...(extracted.rawTurnStateBlocks ?? []),
    ...(explicit?.rawTurnStateBlocks ?? []),
  ]
  const combined = {
    ...pickFields(extracted),
    ...(explicit ? pickFields(explicit) : {}),
    ...(mergedNotes.length > 0 ? { turnNotes: mergedNotes } : {}),
    ...(mergedRawBlocks.length > 0 ? { rawTurnStateBlocks: mergedRawBlocks } : {}),
  } as VolatileStateInput

  return Object.keys(combined).length > 0 ? combined : undefined
}
