import { createHash } from 'node:crypto'

import { redisEnabled, withRedis } from '@/lib/redis'

export type McpSlot = 'allowed' | 'limited' | 'unavailable'

// KEYS[1] is one connection's lane (one call every 200 ms, up to 3.2 s queued);
// KEYS[2] is the server's ceiling (one call every 10 ms, same queue), so one busy
// connection never holds the others back and many together cannot flood the server.
export const consumeMcpSlotScript = `
local time = redis.call('TIME')
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
local lane = math.max(now, tonumber(redis.call('GET', KEYS[1]) or '0')) + 200
local ceiling = math.max(now, tonumber(redis.call('GET', KEYS[2]) or '0')) + 10
if lane - now > 3200 or ceiling - now > 3200 then return 0 end
redis.call('SET', KEYS[1], lane, 'PX', lane - now)
redis.call('SET', KEYS[2], ceiling, 'PX', ceiling - now)
return 1
`

const prefix = 'mexerica:bot-bridge:mcp:v2'

/** The lane of the credential presented; calls without one share a single lane. */
export function mcpSlotKeys(credential?: string) {
  const lane = credential
    ? createHash('sha256').update(credential).digest('hex').slice(0, 32)
    : 'anonymous'

  return [`${prefix}:link:${lane}`, `${prefix}:all`] as const
}

export async function takeMcpSlot(credential?: string): Promise<McpSlot> {
  if (!redisEnabled()) return 'unavailable'
  const result = await withRedis((redis) =>
    redis.eval(consumeMcpSlotScript, 2, ...mcpSlotKeys(credential)),
  )

  return result === 1 ? 'allowed' : result === 0 ? 'limited' : 'unavailable'
}
