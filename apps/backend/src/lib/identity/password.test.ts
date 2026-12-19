import { randomUUID } from 'node:crypto'

import { expect, spyOn, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'
import { useRedis } from '@/lib/test/doubles/redis'

import { signInWithPassword } from './password'

let redisResult: number | null
let accountChecks = 0

useRedis({
  redisEnabled: () => true,
  withRedis: async () => redisResult,
})
useDb({
  db: () => ({
    collection: () => ({
      findOneAndUpdate: async () => ({ count: 1 }),
      findOne: async () => {
        accountChecks++

        return null
      },
    }),
  }),
})

test('password admission uses the local quota during an outage, then goes back to Redis', async () => {
  redisResult = null
  accountChecks = 0
  const verify = spyOn(Bun.password, 'verify').mockResolvedValue(false)
  const password = randomUUID()
  const attempt = (index: number) =>
    signInWithPassword({ email: `fixture-${index}@example.test`, password }, 'fixture-peer')

  try {
    for (let index = 0; index < 30; index++)
      await expect(attempt(index)).rejects.toMatchObject({ code: 'invalid_credentials' })
    await expect(attempt(30)).rejects.toMatchObject({ code: 'login_busy' })
    expect(accountChecks).toBe(30)

    redisResult = 1
    await expect(attempt(30)).rejects.toMatchObject({ code: 'invalid_credentials' })
    expect(accountChecks).toBe(31)

    redisResult = 0
    await expect(attempt(31)).rejects.toMatchObject({ code: 'login_busy' })
    expect(accountChecks).toBe(31)
  } finally {
    verify.mockRestore()
  }
})
