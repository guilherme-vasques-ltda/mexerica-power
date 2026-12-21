import { createHash } from 'node:crypto'

import { anthropicPublicSearchPricing } from '@/config/mexerica-websearch'
import { AppError } from '@/lib/errors'

export const publicSearchUnavailable = () =>
  new AppError(
    409,
    'public_search_unavailable',
    'Public web search is unavailable for this request.',
  )

export const publicSearchCostUnavailable = () =>
  new AppError(
    409,
    'public_search_cost_unverified',
    'We could not verify that this search fits the spending limit. Nothing was sent.',
  )

export type SearchConsent = {
  runtime: string
  connection: string
  model: string
  revision: string
  priceRevision: string
  anthropicVersion: string
  reservedCostMicros: number
  maxOutputTokensPerSample: number
  queryDigest: string
  requestedMaxCostMicros: number
  maxCostMicros: number
  blockedDomains: string[]
  expiresAt: number
}

export type SearchPreview = {
  id: string
  botId: string
  signInDigest: string
  consent: SearchConsent
}

export function searchQuery(text: unknown): text is string {
  return (
    typeof text === 'string' &&
    text === text.trim() &&
    text.length > 0 &&
    text.length <= 500 &&
    !/[\p{Cc}\p{Cs}\u2028-\u202e\u2066-\u2069]/u.test(text)
  )
}

export const searchDigest = (text: string) => createHash('sha256').update(text).digest('hex')

export function quotedSearch(model: string, limit: number, now: number) {
  const {
    models,
    revision,
    anthropicVersion,
    reviewedAt,
    expiresAt,
    searchCostMicros,
    maxSamples,
  } = anthropicPublicSearchPricing
  const rate = models.find((entry) => entry.model === model)

  if (
    !rate ||
    !Number.isSafeInteger(limit) ||
    limit <= 0 ||
    !Number.isFinite(now) ||
    now < reviewedAt ||
    now >= expiresAt
  )
    return
  const tokensPerSample =
    BigInt(rate.contextTokens) * BigInt(rate.inputMicrosPerMillion) +
    BigInt(anthropicPublicSearchPricing.maxOutputTokensPerSample) *
      BigInt(rate.outputMicrosPerMillion)
  const cost =
    BigInt(searchCostMicros) + (BigInt(maxSamples) * tokensPerSample + 999_999n) / 1_000_000n

  const roundedCost = ((cost + 9_999n) / 10_000n) * 10_000n

  if (roundedCost <= BigInt(limit))
    return {
      revision,
      anthropicVersion,
      expiresAt,
      maxRequestCostMicros: Number(roundedCost),
      maxOutputTokensPerSample: anthropicPublicSearchPricing.maxOutputTokensPerSample,
    }
}
