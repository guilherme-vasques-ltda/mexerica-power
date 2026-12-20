import { anthropicPublicSearchPricing } from '@/config/mexerica-websearch'
import { AppError } from '@/lib/errors'

export const publicSearchUnavailable = () =>
  new AppError(
    409,
    'public_search_unavailable',
    'Public web search is unavailable for this request.',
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
  maxCostMicros: number
  blockedDomains: string[]
  expiresAt: number
}

export function consentedSearch(parts: readonly unknown[]) {
  if (parts.length !== 1) return
  const part = parts[0] as { type?: unknown; text?: unknown } | null

  if (part?.type !== 'text' || typeof part.text !== 'string' || part.text.length > 520) return
  const match = /^\/web +(0|[1-9]\d{0,2})(?:\.(\d{1,6}))? +(.{1,500})$/u.exec(part.text)

  if (!match?.[3] || /\p{Cc}/u.test(part.text)) return

  const maxCostMicros = Number(match[1]) * 1_000_000 + Number((match[2] ?? '').padEnd(6, '0'))
  const query = match[3].trim()

  if (!query || maxCostMicros <= 0 || match[0] !== part.text) return

  return { query, maxCostMicros }
}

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

  if (cost <= BigInt(limit))
    return {
      revision,
      anthropicVersion,
      expiresAt,
      maxRequestCostMicros: Number(cost),
      maxOutputTokensPerSample: anthropicPublicSearchPricing.maxOutputTokensPerSample,
    }
}
