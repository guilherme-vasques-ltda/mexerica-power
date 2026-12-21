import {
  COST_BLOCKS,
  PRICES_CHECKED_AT,
  VOICE_PRICES,
  googleSpeechCostUsd,
  priceFor,
  pricePerUnit,
} from './prices'

import type { CostBlock, VoicePrice } from './prices'

/** One provider and model's use in a month, as the usage record summed it: counts only. */
export type UsageRow = {
  block: CostBlock
  provider: string
  model: string | null
  /** Seconds of audio, characters read or tool calls. */
  amount: number
  uses: number
  speechTokens?: { input: number; output: number; uses: number }
}

/** A block's month: what was used and, when every use has a list price, its approximate cost. */
export type BlockCost = {
  seconds: number
  chars: number
  uses: number
  /** Null when no use in the block has a published price ("no estimate"). */
  estimateUsd: number | null
  /** Some uses had no published price and are left out of the estimate. */
  partial?: true
  /** The estimate takes the highest listed rate for a call: "up to". */
  upTo?: true
}

export type CostSummary = {
  month: string
  checkedAt: string
  blocks: Record<CostBlock, BlockCost>
  /** The sum of the blocks that have an estimate; null when none has one. */
  estimateUsd: number | null
}

const UNIT: Record<CostBlock, 'seconds' | 'chars' | 'uses'> = {
  dictation: 'seconds',
  readAloud: 'chars',
  live: 'seconds',
  transcription: 'seconds',
  audioTools: 'uses',
}

const empty = (): BlockCost => ({ seconds: 0, chars: 0, uses: 0, estimateUsd: null })

/** Rounded to a ten-thousandth of a dollar, so sums of tiny prices do not drift. */
const rounded = (usd: number) => Math.round(usd * 10_000) / 10_000

function speechEstimate(month: string, row: UsageRow) {
  if (row.block !== 'readAloud' || row.provider !== 'google' || !row.speechTokens) return null
  const cost = googleSpeechCostUsd(month, row.model, row.speechTokens)

  return cost === null ? null : { cost, partial: row.speechTokens.uses < row.uses }
}

/**
 * The month's use times the list prices, block by block. An estimate only: providers bill by their
 * own rules (minimums, rounding, free tiers, plans), so their invoice is the one that counts.
 */
export function costSummary(
  month: string,
  rows: readonly UsageRow[],
  prices: readonly VoicePrice[] = VOICE_PRICES,
): CostSummary {
  const blocks = Object.fromEntries(COST_BLOCKS.map((block) => [block, empty()])) as Record<
    CostBlock,
    BlockCost
  >

  for (const row of rows) {
    const block = blocks[row.block]
    const unit = UNIT[row.block]

    if (unit !== 'uses') block[unit] += row.amount
    block.uses += row.uses
    const speech = speechEstimate(month, row)

    if (speech) {
      block.estimateUsd = rounded((block.estimateUsd ?? 0) + speech.cost)
      if (speech.partial) block.partial = true
      continue
    }
    if (row.amount <= 0) {
      if (row.uses > 0 && unit !== 'uses') block.partial = true
      continue
    }
    const price = unit === 'uses' ? null : priceFor(row.block, row.provider, row.model, prices)

    if (!price) {
      block.partial = true
      continue
    }
    block.estimateUsd = rounded((block.estimateUsd ?? 0) + row.amount * pricePerUnit(price))
    if (price.upTo) block.upTo = true
  }
  for (const block of Object.values(blocks)) {
    if (block.estimateUsd === null) delete block.partial
  }
  const priced = Object.values(blocks).filter((block) => block.estimateUsd !== null)

  return {
    month,
    checkedAt: PRICES_CHECKED_AT,
    blocks,
    estimateUsd: priced.length
      ? rounded(priced.reduce((sum, block) => sum + (block.estimateUsd ?? 0), 0))
      : null,
  }
}

/** How the month stands against the person's cap: near from 80% of it, reached at 100%. */
export type CapState = 'none' | 'ok' | 'near' | 'reached'

export const CAP_WARNING_SHARE = 0.8

export function capState(estimateUsd: number | null, capUsd: number | null): CapState {
  if (capUsd === null) return 'none'
  const spent = estimateUsd ?? 0

  if (spent >= capUsd) return 'reached'

  return spent >= capUsd * CAP_WARNING_SHARE ? 'near' : 'ok'
}
