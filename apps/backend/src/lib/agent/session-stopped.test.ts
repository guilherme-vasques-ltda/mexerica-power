import { afterEach, expect, test } from 'bun:test'

import { useRedis } from '@/lib/test/doubles/redis'
import { config } from '@/config'

import { sessionStopped, stoppedSince } from './session-stopped'

const enabled = config.redis.enabled
const keys = new Map<string, string>()
let answers = true
let kept = 0

useRedis({
  redisEnabled: () => config.redis.enabled,
  withRedis: (async (op: (client: unknown) => unknown) =>
    answers
      ? op({
          set: async (key: string, value: string, _ex: string, seconds: number) => {
            keys.set(key, value)
            kept = seconds

            return 'OK'
          },
          get: async (key: string) => keys.get(key) ?? null,
        })
      : null) as never,
})

afterEach(() => {
  config.redis.enabled = enabled
  answers = true
})

test('a Stop taken by another replica is seen here, and only for its own session', async () => {
  config.redis.enabled = true
  const before = Date.now()

  sessionStopped('owner', 'here')
  // What the other replica wrote: the same key, which this one never remembered itself.
  const [[key, at]] = [...keys] as [[string, string]]

  keys.set(key.replace('owner:here', 'owner:there'), at)

  expect(kept).toBeGreaterThan(0)
  expect(await stoppedSince('owner', 'there', before)).toBe(true)
  expect(await stoppedSince('owner', 'other', before)).toBe(false)
})

test('when Redis does not answer, the wait is kept as after a Stop', async () => {
  config.redis.enabled = true
  answers = false

  expect(await stoppedSince('owner', 'unknown', 0)).toBe(true)
})

test('without Redis, a Stop is remembered here', async () => {
  config.redis.enabled = false
  const before = Date.now()

  sessionStopped('owner', 'alone')

  expect(await stoppedSince('owner', 'alone', before)).toBe(true)
  expect(await stoppedSince('owner', 'never', before)).toBe(false)
})

test('a turn that started after the Stop is not the stopped one, on any replica', async () => {
  config.redis.enabled = true
  sessionStopped('owner', 'next')
  await Bun.sleep(2)
  const later = Date.now()

  keys.set('atlas:agentrun-stopped:owner:next-there', String(later - 1))

  expect(await stoppedSince('owner', 'next', later)).toBe(false)
  expect(await stoppedSince('owner', 'next-there', later)).toBe(false)
  expect(await stoppedSince('owner', 'next-there', later - 1)).toBe(true)
})
