import type { SummaryLimits, SummaryOffer, SummaryTarget } from './openai-background-summary'

export const COMPACT_AT_MIN = 80_000
export const COMPACT_AT_MAX = 1_000_000
export const COMPACT_AT_STEP = 20_000
export const DEFAULT_AUTO_COMPACTION = { enabled: true, compactAtTokens: 300_000 }

/** `inclusive`: the higher price starts at `above` itself. */
export type PriceStep = { above: number; compactAt: number; inclusive?: true }
export type AutoCompaction = {
  enabled: boolean
  compactAtTokens: number
  /** No limit saved: a model's price step may lower it. Absent on older servers. */
  automatic?: boolean
  /** The step of the model that was asked about, when it has one. */
  priceStep?: PriceStep
}
/** `compactAtTokens: null` forgets the saved limit. Only send it to a server that says `automatic`. */
export type AutoCompactionPatch = { enabled?: boolean; compactAtTokens?: number | null }
export type AutoCompactionWindowApi = {
  mexericaReadAutoCompaction(teamId: string, model?: string): Promise<AutoCompaction | null>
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

function isPriceStep(value: unknown): value is PriceStep {
  if (!value || typeof value !== 'object' || !('above' in value) || !('compactAt' in value))
    return false
  const { above, compactAt } = value

  return [above, compactAt].every((tokens) => Number.isSafeInteger(tokens) && Number(tokens) > 0)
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

  const settings: AutoCompaction = {
    enabled: value.enabled,
    compactAtTokens: value.compactAtTokens,
  }

  if ('automatic' in value && typeof value.automatic === 'boolean')
    settings.automatic = value.automatic
  if ('priceStep' in value && isPriceStep(value.priceStep)) {
    const { above, compactAt } = value.priceStep

    settings.priceStep = { above, compactAt }
    if ('inclusive' in value.priceStep && value.priceStep.inclusive === true)
      settings.priceStep.inclusive = true
  }

  return settings
}

export const autoCompactionPath = (teamId: string) =>
  `/teams/${encodeURIComponent(teamId)}/auto-compaction`

export async function fetchAutoCompaction(
  teamId: string,
  read: (path: string) => Promise<unknown>,
  model?: string,
): Promise<AutoCompaction | null> {
  const features = await read('/agent/bots/capabilities')

  if (
    !features ||
    typeof features !== 'object' ||
    !('autoCompaction' in features) ||
    features.autoCompaction !== 1
  )
    return null

  const query = model ? `?model=${encodeURIComponent(model)}` : ''

  return parseAutoCompaction(await read(`${autoCompactionPath(teamId)}${query}`))
}
