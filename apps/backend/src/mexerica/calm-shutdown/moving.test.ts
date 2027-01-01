import { beforeEach, expect, test } from 'bun:test'

import { useRedis } from '@/lib/test/doubles/redis'

import type { LocalRuntimePresence } from '@/lib/agent/devices/local-runtime/presence'

const keys = new Set<string>()
const redis = {
  set: async (key: string) => {
    keys.add(key)

    return 'OK'
  },
  exists: async (key: string) => (keys.has(key) ? 1 : 0),
}

useRedis({
  redisEnabled: () => true,
  // As the real one: an operation that fails, such as one another suite left running, answers null.
  withRedis: (async (op: (client: never) => Promise<unknown>) => {
    try {
      return await op(redis as never)
    } catch {
      return null
    }
  }) as never,
})

const { markMoving, presenceOf } = await import('./moving')
const here = { conn: 'c2', seenAt: 1, status: { agents: {} } } as LocalRuntimePresence

beforeEach(() => keys.clear())

test('input for a computer that is changing servers waits until it reports there', async () => {
  await markMoving('ana', 'laptop')
  const reads = [null, { conn: 'c2', seenAt: 1 }, here]

  expect(await presenceOf('ana', 'laptop', true, async () => reads.shift()!)).toBe(here)
  expect(reads).toEqual([])
})

test('a computer that is just off is said to be off at once', async () => {
  let reads = 0
  const off = async () => {
    reads++

    return null
  }

  await markMoving('ana', 'other')
  expect(await presenceOf('ana', 'laptop', true, off)).toBeNull()
  expect(await presenceOf('ana', 'other', false, off)).toBeNull()
  expect(reads).toBe(2)
})

test('a computer that never arrives stops being waited for', async () => {
  await markMoving('ana', 'laptop')
  setTimeout(() => keys.clear(), 200)
  expect(await presenceOf('ana', 'laptop', true, async () => null)).toBeNull()
})
