import type { SummaryLimits, SummaryOffer, SummaryTarget } from './openai-background-summary'

export const COMPACT_AT_MIN = 80_000
export const COMPACT_AT_MAX = 1_000_000
export const COMPACT_AT_STEP = 20_000
export const DEFAULT_AUTO_COMPACTION = { enabled: true, compactAtTokens: 300_000 }

export type AutoCompaction = { enabled: boolean; compactAtTokens: number }
export type AutoCompactionPatch = Partial<AutoCompaction>
export type AutoCompactionWindowApi = {
  mexericaReadAutoCompaction(teamId: string): Promise<AutoCompaction | null>
  mexericaSaveAutoCompaction(teamId: string, patch: AutoCompactionPatch): Promise<unknown>
  mexericaBackgroundSummary(target: SummaryTarget): Promise<SummaryOffer | null>
  mexericaSaveBackgroundSummary(
    target: SummaryTarget,
    limits: SummaryLimits | null,
  ): Promise<SummaryOffer | null>
}

export function isCompactAtTokens(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= COMPACT_AT_MIN &&
    value <= COMPACT_AT_MAX &&
    (value - COMPACT_AT_MIN) % COMPACT_AT_STEP === 0
  )
}

export function parseAutoCompaction(value: unknown): AutoCompaction | null {
  if (
    !value ||
    typeof value !== 'object' ||
    !('enabled' in value) ||
    typeof value.enabled !== 'boolean' ||
    !('compactAtTokens' in value) ||
    !isCompactAtTokens(value.compactAtTokens)
  )
    return null

  return { enabled: value.enabled, compactAtTokens: value.compactAtTokens }
}

export const autoCompactionPath = (teamId: string) =>
  `/teams/${encodeURIComponent(teamId)}/auto-compaction`

export async function fetchAutoCompaction(
  teamId: string,
  read: (path: string) => Promise<unknown>,
): Promise<AutoCompaction | null> {
  const features = await read('/agent/bots/capabilities')

  if (
    !features ||
    typeof features !== 'object' ||
    !('autoCompaction' in features) ||
    features.autoCompaction !== 1
  )
    return null

  return parseAutoCompaction(await read(autoCompactionPath(teamId)))
}
