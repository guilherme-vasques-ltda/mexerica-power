// What fal.ai says a request would cost, asked before the person approves it. Estimating is free. No
// text or file goes along: only the settings and the lengths, so the content waits for the yes.
// https://fal.ai/docs/platform-apis/v1/models/pricing/estimate
import { z } from 'zod'

import type { FalRequest } from './fal'

const URL_LIKE = /^(?:https?:|data:)/iu
const WRITTEN = /prompt|text|lyrics|caption|description|script/iu
const SETTING = /^[\w.:-]{1,40}$/u
const STAND_IN = 'https://example.com/file.png'

export const isFileValue = (value: unknown) =>
  typeof value === 'string' && URL_LIKE.test(value)

/** Undefined when the price depends on a file only fal.ai could measure. */
function masked(value: unknown, name: string): unknown {
  if (Array.isArray(value)) {
    const items = value.map((item) => masked(item, name))

    return items.includes(undefined) ? undefined : items
  }
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value).map(([key, item]) => [key, masked(item, key)] as const)

    return entries.some(([, item]) => item === undefined) ? undefined : Object.fromEntries(entries)
  }
  if (typeof value !== 'string') return value
  if (isFileValue(value)) return /video|audio/iu.test(name) ? undefined : STAND_IN

  return !WRITTEN.test(name) && SETTING.test(value) ? value : 'x'.repeat(value.length)
}

/** Null when there is nothing worth asking. */
export function falEstimate(
  key: string,
  endpoint: string,
  input: Record<string, unknown>,
): FalRequest | null {
  const settings = masked(input, '')

  if (settings === undefined) return null

  return {
    url: 'https://api.fal.ai/v1/models/pricing/estimate?expand=account_pricing',
    method: 'POST',
    headers: {
      Accept: 'application/json',
      Authorization: `Key ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ items: [{ endpoint_id: endpoint, input: settings }] }),
    maxBytes: 256 * 1024,
    timeoutMs: 10_000,
  }
}

const estimate = z.object({
  currency: z.literal('USD'),
  status: z.literal('complete'),
  confidence: z.enum(['exact', 'approximate']),
  cost_total: z.string().regex(/^\d{1,6}(?:\.\d+)?$/u),
})

/** In millionths of a dollar; null unless fal.ai priced all of it. */
export function readEstimate(bytes: Uint8Array): number | null {
  try {
    const read = estimate.safeParse(JSON.parse(new TextDecoder().decode(bytes)))

    return read.success ? Math.ceil(Number(read.data.cost_total) * 1_000_000) : null
  } catch {
    return null
  }
}
