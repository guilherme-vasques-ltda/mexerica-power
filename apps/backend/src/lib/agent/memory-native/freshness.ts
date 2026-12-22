// Default shelf life per memory type (adapted from HKUDS/Vibe-Trading, MIT).
// Nothing is deleted or rewritten automatically: staleness only flags older
// notes so both people and Bots know to re-verify them before relying on them.
import type { AgentMemoryRecordType } from './types'

export const DEFAULT_SHELF_LIFE_DAYS: Record<AgentMemoryRecordType, number> = {
  fact: 90,
  artifact: 30,
  episode: 14,
}

const NEVER_STALE_CATEGORIES = new Set([
  'preference',
  'preferences',
  'preferencia',
  'preferencias',
  'rule',
  'rules',
  'regra',
  'regras',
  'policy',
  'policies',
  'politica',
  'politicas',
])

const DAY_MS = 86_400_000
const foldCategory = (value: string) =>
  value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')

type Protection = { categories?: readonly string[]; profileSlot?: number | null }

/** Pinned to the profile, or a preference, rule or policy: never aged or tidied. */
export function isProtectedMemory({ categories, profileSlot }: Protection): boolean {
  return (
    profileSlot != null ||
    Boolean(categories?.some((category) => NEVER_STALE_CATEGORIES.has(foldCategory(category))))
  )
}

export function memoryShelfLifeDays(
  input: Protection & { type: AgentMemoryRecordType },
): number | null {
  if (isProtectedMemory(input)) return null

  return DEFAULT_SHELF_LIFE_DAYS[input.type]
}

/** The latest moment a person or Bot vouched for the text: an edit or a "Useful" mark. */
export function confirmedAt(row: { updatedAt: Date; lastVerifiedAt?: Date }): Date {
  const { updatedAt, lastVerifiedAt } = row

  return lastVerifiedAt && lastVerifiedAt > updatedAt ? lastVerifiedAt : updatedAt
}

export function memoryFreshness(
  input: {
    type: AgentMemoryRecordType
    categories?: readonly string[]
    profileSlot?: number | null
    updatedAt: Date
    lastVerifiedAt?: Date
    validUntil?: Date | null
    feedback?: 'useful' | 'wrong'
  },
  now = new Date(),
): { stale: boolean; staleAfterDays: number | null } {
  const staleAfterDays = memoryShelfLifeDays(input)

  if (input.feedback === 'wrong') return { stale: true, staleAfterDays }
  if (input.validUntil && input.validUntil.getTime() <= now.getTime()) {
    return { stale: true, staleAfterDays }
  }
  // A date someone chose replaces the default period.
  if (staleAfterDays === null || input.validUntil) return { stale: false, staleAfterDays }

  const stale = confirmedAt(input).getTime() + staleAfterDays * DAY_MS < now.getTime()

  return { stale, staleAfterDays }
}

/** Share of the time left before a memory asks for a check: 1 just confirmed, 0 due, null never.
 * A date someone chose replaces the default period. */
export function freshnessRatio(
  input: Parameters<typeof memoryFreshness>[0],
  now = new Date(),
): number | null {
  const { stale, staleAfterDays } = memoryFreshness(input, now)
  const from = confirmedAt(input).getTime()

  if (stale) return 0
  if (staleAfterDays === null && !input.validUntil) return null
  const until = input.validUntil?.getTime() ?? from + Number(staleAfterDays) * DAY_MS

  return Math.min(1, (until - now.getTime()) / Math.max(1, until - from))
}

export const SOON_MS = 15 * DAY_MS

/** Age at which a type starts to be "due soon". At most half of a short period,
 * so a memory just confirmed does not ask again right away. */
export const soonAgeMs = (days: number) => days * DAY_MS - Math.min(SOON_MS, (days * DAY_MS) / 2)

/** Which review list a live memory belongs to. Expired and incorrect ones have their own state. */
export function checkState(
  input: Parameters<typeof memoryFreshness>[0],
  now = new Date(),
): 'stale' | 'soon' | null {
  const { feedback, validUntil } = input

  if (feedback === 'wrong' || (validUntil && validUntil <= now)) return null
  const { stale, staleAfterDays } = memoryFreshness(input, now)

  if (stale) return 'stale'
  if (validUntil) return validUntil.getTime() - now.getTime() <= SOON_MS ? 'soon' : null
  const age = now.getTime() - confirmedAt(input).getTime()

  return staleAfterDays !== null && age > soonAgeMs(staleAfterDays) ? 'soon' : null
}
