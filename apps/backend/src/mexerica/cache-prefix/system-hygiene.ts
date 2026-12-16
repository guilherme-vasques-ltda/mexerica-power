import { createHash } from 'node:crypto'

import type { VolatileStateInput } from './types'

const PROTECTED_BRAND_BLOCKS =
  /(<nuphos_instructions>[\s\S]*?<\/nuphos_instructions>|<nuphos_bot_identity>[\s\S]*?<\/nuphos_bot_identity>)/gu
const CLIENT_TIME_BLOCK = /<mexerica_client_time>([\s\S]*?)<\/mexerica_client_time>/gu
const TURN_STATE_BLOCK = /<mexerica_turn_state>([\s\S]*?)<\/mexerica_turn_state>/gu
const TIMEZONE_TAG = /<timezone>([^<\n]+)<\/timezone>/u
const CURRENT_DATE_TAG = /<current_date>([^<\n]+)<\/current_date>/u
const CURRENT_TIME_TAG = /<current_time>([^<\n]+)<\/current_time>/u

export type SystemHygieneResult = {
  readonly staticSystem: string
  readonly extractedState: VolatileStateInput
  readonly volatileBlocksMoved: number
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

function extractClientTimeFields(
  inner: string,
  state: {
    timeZone?: string
    clientDate?: string
    clientTime?: string
  },
): void {
  const zone = TIMEZONE_TAG.exec(inner)?.[1]?.trim()
  const date = CURRENT_DATE_TAG.exec(inner)?.[1]?.trim()
  const time = CURRENT_TIME_TAG.exec(inner)?.[1]?.trim()

  if (zone) state.timeZone = zone
  if (date) state.clientDate = date
  if (time) state.clientTime = time
}

function stripSegmentVolatileBlocks(
  segment: string,
  state: {
    timeZone?: string
    clientDate?: string
    clientTime?: string
    turnNotes: string[]
  },
): { text: string; moved: number } {
  let moved = 0
  let cleaned = segment.replace(CLIENT_TIME_BLOCK, (_match, inner: string) => {
    moved++
    extractClientTimeFields(inner, state)

    return ''
  })

  cleaned = cleaned.replace(TURN_STATE_BLOCK, (_match, inner: string) => {
    moved++
    const trimmed = inner.trim()

    if (trimmed) state.turnNotes.push(trimmed)

    return ''
  })

  return { text: cleaned, moved }
}

/**
 * Strips known volatile blocks from the system prompt while leaving user/bot
 * instruction blocks untouched so KV-cache prefixes stay byte-stable across turns.
 */
export function stripVolatileSystemBlocks(systemText: string): SystemHygieneResult {
  const normalized = normalizeNewlines(systemText)
  const extracted: {
    timeZone?: string
    clientDate?: string
    clientTime?: string
    turnNotes: string[]
  } = { turnNotes: [] }
  let volatileBlocksMoved = 0

  const parts = normalized.split(PROTECTED_BRAND_BLOCKS).map((part, index) => {
    if (index % 2 === 1) return part
    const stripped = stripSegmentVolatileBlocks(part, extracted)

    volatileBlocksMoved += stripped.moved

    return stripped.text
  })

  const staticSystem = parts
    .join('')
    .replace(/\n{3,}/gu, '\n\n')
    .trim()

  const extractedState: VolatileStateInput = {
    ...(extracted.timeZone ? { timeZone: extracted.timeZone } : {}),
    ...(extracted.clientDate ? { clientDate: extracted.clientDate } : {}),
    ...(extracted.clientTime ? { clientTime: extracted.clientTime } : {}),
    ...(extracted.turnNotes.length > 0 ? { turnNotes: extracted.turnNotes } : {}),
  }

  return {
    staticSystem,
    extractedState,
    volatileBlocksMoved,
  }
}

/** Normalizes, filters, joins and strips volatile blocks from static system segments. */
export function composeStaticSystem(segments: readonly string[]): SystemHygieneResult {
  const joined = segments
    .map((segment) => normalizeNewlines(segment).trim())
    .filter((segment) => segment.length > 0)
    .join('\n\n')

  if (!joined) {
    return {
      staticSystem: '',
      extractedState: {},
      volatileBlocksMoved: 0,
    }
  }

  return stripVolatileSystemBlocks(joined)
}
