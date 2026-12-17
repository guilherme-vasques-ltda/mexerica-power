import { redisEnabled, withRedis } from '@/lib/redis'

export type McpSlot = 'allowed' | 'limited' | 'unavailable'

export const consumeMcpSlotScript = `
local time = redis.call('TIME')
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
local next = math.max(now, tonumber(redis.call('GET', KEYS[1]) or '0')) + 200
if next - now > 3200 then return 0 end
redis.call('SET', KEYS[1], next, 'PX', next - now)
return 1
`

export async function takeMcpSlot(): Promise<McpSlot> {
  if (!redisEnabled()) return 'unavailable'
  const result = await withRedis((redis) =>
    redis.eval(consumeMcpSlotScript, 1, 'mexerica:grok-bridge:mcp:v1'),
  )

  return result === 1 ? 'allowed' : result === 0 ? 'limited' : 'unavailable'
}
