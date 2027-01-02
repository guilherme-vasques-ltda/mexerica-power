import { locale, t } from '../../i18n/index.ts'

import { durationText } from './transcription-text.ts'

/** The blocks of Settings > Voice that spend on the person's own key, as the server counts them. */
export const COST_BLOCKS = [
  'dictation',
  'readAloud',
  'live',
  'transcription',
  'audioTools',
] as const
export type CostBlock = (typeof COST_BLOCKS)[number]

const PRICE_UNITS = ['minute', 'hour', 'kchars', 'mchars'] as const

export type PriceUnit = (typeof PRICE_UNITS)[number]

/** A block's month: what was used and, when the server could price it, an approximate cost. */
export type BlockCost = {
  seconds: number
  chars: number
  uses: number
  /** Null means "no estimate": no use in the block has a published price. */
  estimateUsd: number | null
  partial?: true
  upTo?: true
}

/** A provider's public list price, as the server read it on its page. */
export type VoicePrice = {
  block: Exclude<CostBlock, 'audioTools'>
  provider: string
  models?: string[]
  usd: number
  unit: PriceUnit
  upTo?: true
  checkedAt: string
  source: string
}

export type CapState = 'none' | 'ok' | 'near' | 'reached'

export type CostSummary = {
  month: string
  checkedAt: string
  blocks: Record<CostBlock, BlockCost>
  estimateUsd: number | null
}

export type VoiceCost = CostSummary & {
  cap: { usd: number | null; state: CapState }
  prices: VoicePrice[]
}

const count = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
const usdOrNull = (value: unknown) => (value === null ? null : count(value))
const DAY = /^\d{4}-\d{2}-\d{2}$/u

function parseBlock(value: unknown): BlockCost | null {
  const block = value as Partial<Record<keyof BlockCost, unknown>> | null

  if (!block || typeof block !== 'object') return null
  const seconds = count(block.seconds)
  const chars = count(block.chars)
  const uses = count(block.uses)
  const estimateUsd = usdOrNull(block.estimateUsd)

  if (seconds === null || chars === null || uses === null) return null
  if (block.estimateUsd !== null && estimateUsd === null) return null

  return {
    seconds,
    chars,
    uses,
    estimateUsd,
    ...(block.partial === true ? { partial: true as const } : {}),
    ...(block.upTo === true ? { upTo: true as const } : {}),
  }
}

/** A month's summary from the server; anything malformed shows nothing rather than a wrong number. */
export function parseCostSummary(value: unknown): CostSummary | null {
  const body = value as Partial<Record<keyof CostSummary, unknown>> | null

  if (!body || typeof body !== 'object') return null
  if (typeof body.month !== 'string' || typeof body.checkedAt !== 'string') return null
  if (!DAY.test(body.checkedAt)) return null
  const raw = body.blocks as Record<string, unknown> | undefined
  const blocks = {} as Record<CostBlock, BlockCost>

  for (const name of COST_BLOCKS) {
    const block = parseBlock(raw?.[name])

    if (!block) return null
    blocks[name] = block
  }
  const estimateUsd = usdOrNull(body.estimateUsd)

  if (body.estimateUsd !== null && estimateUsd === null) return null

  return { month: body.month, checkedAt: body.checkedAt, blocks, estimateUsd }
}

function parsePrice(value: unknown): VoicePrice | null {
  const row = value as Partial<Record<keyof VoicePrice, unknown>> | null

  if (!row || typeof row !== 'object') return null
  const usd = count(row.usd)
  const block = COST_BLOCKS.find((name) => name !== 'audioTools' && name === row.block)
  const unit = PRICE_UNITS.find((name) => name === row.unit)
  const models = Array.isArray(row.models)
    ? row.models.filter((model): model is string => typeof model === 'string')
    : undefined

  if (!usd || !block || block === 'audioTools' || !unit || typeof row.provider !== 'string')
    return null
  if (typeof row.checkedAt !== 'string' || typeof row.source !== 'string') return null
  if (!row.source.startsWith('https://')) return null

  return {
    block,
    provider: row.provider,
    ...(models?.length ? { models } : {}),
    usd,
    unit,
    ...(row.upTo === true ? { upTo: true as const } : {}),
    checkedAt: row.checkedAt,
    source: row.source,
  }
}

const CAP_STATES: readonly CapState[] = ['none', 'ok', 'near', 'reached']

/** The person's month, the cap and the price table; a row this app does not know is dropped. */
export function parseVoiceCost(value: unknown): VoiceCost | null {
  const summary = parseCostSummary(value)
  const body = value as { cap?: { usd?: unknown; state?: unknown }; prices?: unknown } | null
  const capUsd = usdOrNull(body?.cap?.usd)
  const state = CAP_STATES.find((name) => name === body?.cap?.state)

  if (!summary || !state || (body?.cap?.usd !== null && !capUsd)) return null
  const prices = Array.isArray(body?.prices)
    ? body.prices.map(parsePrice).filter((row): row is VoicePrice => row !== null)
    : []

  return { ...summary, cap: { usd: capUsd, state }, prices }
}

/** "≈ US$1.20", in the app's language; a cost under a cent reads as less than one. */
export function approxUsd(usd: number, language: string = locale): string {
  const money = (amount: number) =>
    new Intl.NumberFormat(language, { style: 'currency', currency: 'USD' }).format(amount)

  if (usd > 0 && usd < 0.01) return t('≈ less than {amount}', { amount: money(0.01) })

  return t('≈ {amount}', { amount: money(usd) })
}

/** A table day ("2026-12-19") as a date in the app's language. */
export function dayText(day: string, language: string = locale): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString(language, {
    dateStyle: 'medium',
    timeZone: 'UTC',
  })
}

export function usdText(usd: number, language: string = locale): string {
  return new Intl.NumberFormat(language, { style: 'currency', currency: 'USD' }).format(usd)
}

/** A block's estimate as a line: "≈ US$0.40", "up to ≈ US$0.40" or "No estimate". */
export function estimateText(block: Pick<BlockCost, 'estimateUsd' | 'upTo'>): string {
  if (block.estimateUsd === null) return t('No estimate')

  return block.upTo
    ? t('up to {amount}', { amount: approxUsd(block.estimateUsd) })
    : approxUsd(block.estimateUsd)
}

/** What a block used this month, in words the person knows. */
export function usedText(block: CostBlock, cost: BlockCost, language: string = locale): string {
  if (block === 'readAloud')
    return t('{n} characters read', { n: new Intl.NumberFormat(language).format(cost.chars) })
  if (block === 'audioTools') return t('{n} uses', { n: cost.uses })

  return durationText(Math.ceil(cost.seconds / 60))
}

const PER_UNIT: Record<PriceUnit, number> = { minute: 1, hour: 1 / 60, kchars: 1, mchars: 1 / 1000 }

/**
 * The calculator, in this app only: "if I use X minutes (or thousand characters) a month, it comes
 * to about Y". Minutes for audio, thousands of characters for reading aloud.
 */
export function calculate(price: VoicePrice, amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0

  return Math.round(price.usd * PER_UNIT[price.unit] * amount * 10_000) / 10_000
}

/** The amount the calculator asks for: minutes of audio, or thousands of characters read. */
export const calculatorUnit = (price: VoicePrice): 'minutes' | 'kchars' =>
  price.unit === 'kchars' || price.unit === 'mchars' ? 'kchars' : 'minutes'
