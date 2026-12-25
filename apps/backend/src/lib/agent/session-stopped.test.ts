import { afterEach, expect, test } from 'bun:test'

import { useRedis } from '@/lib/test/doubles/redis'
import { config } from '@/config'

import { sessionStopped, stoppedLately } from './session-stopped'

const enabled = config.redis.enabled
const keys = new Map<string, number>()
let answers = true

useRedis({
  redisEnabled: () => config.redis.enabled,
  withRedis: (async (op: (client: unknown) => unknown) =>
    answers
      ? op({
          set: async (key: string, _value: string, _ex: string, seconds: number) => {
            keys.set(key, seconds)

            return 'OK'
          },
          exists: async (key: string) => Number(keys.has(key)),
        })
      : null) as never,
})

afterEach(() => {
  config.redis.enabled = enabled
  answers = true
})

test('a Stop taken by another replica is seen here, and only for its own session', async () => {
  config.redis.enabled = true
  sessionStopped('owner', 'here')
  // What the other replica wrote: the same key, which this one never remembered itself.
  const [[key, seconds]] = [...keys] as [[string, number]]

  keys.set(key.replace('owner:here', 'owner:there'), seconds)

  expect(seconds).toBeGreaterThan(0)
  expect(await stoppedLately('owner', 'there')).toBe(true)
  expect(await stoppedLately('owner', 'other')).toBe(false)
})

test('when Redis does not answer, the wait is kept as after a Stop', async () => {
  config.redis.enabled = true
  answers = false

  expect(await stoppedLately('owner', 'unknown')).toBe(true)
})

test('without Redis, a Stop is remembered here', async () => {
  config.redis.enabled = false
  sessionStopped('owner', 'alone')

  expect(await stoppedLately('owner', 'alone')).toBe(true)
  expect(await stoppedLately('owner', 'never')).toBe(false)
})
