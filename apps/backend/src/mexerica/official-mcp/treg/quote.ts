// What a Treg tool costs, read from Treg's own catalog by this server, never from what the Bot says.
import { z } from 'zod'

import { AppError } from '@/lib/errors'

import type { TregAnswer, TregCall } from './client'

/** A catalog id only: an id with a path, a query or a variant can reach something the card did not name. */
export const TREG_TOOL_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/u

/** What a tool with no price may still take when a paid route of it answers. */
const FREE_LIMIT = 0.01
const MICRO = 1_000_000

const catalogAnswer = z.object({
  endpoint: z.object({
    id: z.string(),
    name: z.string().nullish(),
    kind: z.string().nullish(),
  }),
  usd_per_call: z.number().nonnegative().finite().nullish(),
})

export type TregQuote = {
  id: string
  name: string
  /** What one use usually costs; null when Treg publishes no single price. */
  price: number | null
  /** The most Treg may hold for this use, sent with the call. */
  limit: number
}

/** Rounded up to Treg's own unit, so a price below it still fits its limit. */
const toMicro = (usd: number) => Math.ceil(Number((usd * MICRO).toFixed(3))) / MICRO

export async function quoteOf(
  call: TregCall,
  toolId: string,
  maxCostUsd: number | undefined,
): Promise<TregQuote> {
  const answer: TregAnswer = await call('catalog_get', { endpoint_id: toolId })
  const parsed = catalogAnswer.safeParse(answer.data)

  if (answer.isError || !parsed.success || parsed.data.endpoint.id !== toolId) {
    throw new AppError(
      404,
      'treg_no_quote',
      'Treg gave no catalog entry for this tool, so nothing ran. Find the exact id with catalog_search.',
    )
  }
  const { endpoint, usd_per_call: price = null } = parsed.data

  // A tool another person built on Treg sets its price and its limit in another way.
  if (endpoint.kind === 'hub') {
    throw new AppError(
      403,
      'treg_not_supported',
      'Tools built by other Treg users do not run from Mexerica yet. Nothing ran.',
    )
  }
  if (price === null && maxCostUsd === undefined) {
    throw new AppError(
      400,
      'treg_limit_needed',
      'The price of this tool varies. Read it with catalog_get and call again with maxCostUsd, the most this use may cost. Nothing ran.',
    )
  }

  return {
    id: toolId,
    name: endpoint.name ?? '',
    price,
    limit: toMicro(maxCostUsd ?? (price || FREE_LIMIT)),
  }
}
