import { createHash } from 'node:crypto'

import type { withRedis } from '@/lib/redis'

const digest = (id: string) => createHash('sha256').update(id).digest('hex')
const focusKey = (user: string) => `push:focus:${digest(user)}`
const receiptKey = (reply: string) => `push:receipt:${digest(reply)}`
const clock = `
local t = redis.call('TIME')
local now = t[1] * 1000 + math.floor(t[2] / 1000)
`
const focus = `${clock}
local devices = cjson.decode(redis.call('GET', KEYS[1]) or '{}')
local ttl = tonumber(ARGV[1])
local oldest, count = nil, 0
for login, hint in pairs(devices) do
  if now - hint.at >= ttl then
    devices[login] = nil
  else
    count = count + 1
    if not oldest or hint.at < devices[oldest].at then oldest = login end
    if hint.team == ARGV[2] and hint.at <= now and not ARGV[3] then return now end
  end
end
if not ARGV[3] then return 0 end
if count >= 32 and not devices[ARGV[3]] then devices[oldest] = nil end
devices[ARGV[3]] = {team=ARGV[2], at=now}
return redis.call('SET', KEYS[1], cjson.encode(devices), 'PX', ttl)
`

export function sharedSignals(run: typeof withRedis) {
  return {
    async focus(user: string, team: string, login: string, ttl: number) {
      await run((c) => c.eval(focus, 1, focusKey(user), ttl, digest(team), digest(login)))
    },
    async start(user: string, team: string, ttl: number) {
      const at = await run((c) => c.eval(focus, 1, focusKey(user), ttl, digest(team)))

      return typeof at === 'number' ? { active: at > 0, at } : null
    },
    async read(reply: string, ttl: number) {
      await run((c) =>
        c.eval(
          `${clock}return redis.call('SET', KEYS[1], now, 'PX', ARGV[1], 'NX')`,
          1,
          receiptKey(reply),
          ttl,
        ),
      )
    },
    async readAt(reply: string) {
      const result = await run(async (c) => ({ value: await c.get(receiptKey(reply)) }))

      if (!result) return null
      if (result.value === null) return undefined
      const at = Number(result.value)

      return Number.isSafeInteger(at) && at > 0 ? at : null
    },
  }
}
