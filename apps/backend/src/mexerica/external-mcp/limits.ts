import { consumeLocal, consumeQuota } from '@/lib/download-handoff-rate-limit'
import { clientIp } from '@/lib/request-origin'

import type { Context } from 'hono'

/** Whether `key` is over its limit; while the shared count is down, this process counts alone. */
export async function overLimit(key: string, limit: number, windowSeconds: number) {
  const window = { key: `external-mcp:${key}`, limit, windowSeconds }
  const shared = await consumeQuota(window)

  return (shared === 'unavailable' ? consumeLocal([window]) : shared) === 'limited'
}

export const callerOverLimit = (c: Context, what: string, limit: number, windowSeconds: number) =>
  overLimit(`${what}:${clientIp(c) ?? 'unknown'}`, limit, windowSeconds)
