import { z } from 'zod'

import { AppError } from '@/lib/errors'

const quoteSchema = z
  .object({
    model: z.string().min(1).max(200),
    revision: z
      .string()
      .min(1)
      .max(64)
      .regex(/^[a-zA-Z0-9._-]+$/u),
    expiresAt: z.string().datetime(),
    searchCostMicros: z.number().int().positive().max(1_000_000_000),
    maxBilledInputTokens: z.number().int().positive().max(10_000_000),
    inputMicrosPerMillion: z.number().int().positive().max(1_000_000_000),
    outputMicrosPerMillion: z.number().int().positive().max(1_000_000_000),
  })
  .strict()
const quotesSchema = z.array(quoteSchema).max(100)
const outputTokens = 512n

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
  reservedCostMicros: number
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

export function quotedSearch(raw: string | undefined, model: string, limit: number, now: number) {
  if (!raw || raw.length > 64_000) return
  try {
    const parsed = quotesSchema.safeParse(JSON.parse(raw))
    const quotes = parsed.success ? parsed.data.filter((quote) => quote.model === model) : []
    const quote = quotes[0]

    if (quotes.length !== 1 || !quote || Date.parse(quote.expiresAt) <= now) return
    const tokenCost =
      BigInt(quote.maxBilledInputTokens) * BigInt(quote.inputMicrosPerMillion) +
      outputTokens * BigInt(quote.outputMicrosPerMillion)
    const cost = BigInt(quote.searchCostMicros) + (tokenCost + 999_999n) / 1_000_000n

    if (cost <= BigInt(limit)) return { ...quote, maxRequestCostMicros: Number(cost) }
  } catch {
    return
  }
}
