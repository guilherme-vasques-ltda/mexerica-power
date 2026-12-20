import { randomUUID } from 'node:crypto'
import { expect, test } from 'bun:test'
import Redis from 'ioredis'

import { consumeMcpSlotScript } from './rate-limit'

test.skipIf(!process.env.TEST_REDIS_SOCKET)(
  'two clients share one connection burst and recover at five requests per second',
  async () => {
    const path = process.env.TEST_REDIS_SOCKET!
    const clients = [new Redis({ path }), new Redis({ path })] as const
    const lane = `test:bot-bridge:${randomUUID()}`
    const ceiling = `test:bot-bridge:${randomUUID()}`
    const take = (i: number, key = lane) =>
      clients[i % 2 === 0 ? 0 : 1].eval(consumeMcpSlotScript, 2, key, ceiling)

    try {
      await Promise.all(clients.map((client) => client.ping()))
      const results = await Promise.all(Array.from({ length: 32 }, (_, index) => take(index)))

      expect(results.filter((result) => result === 1)).toHaveLength(16)
      expect(results.filter((result) => result === 0)).toHaveLength(16)
      // Another connection is not held back by the busy one.
      expect(await take(0, `test:bot-bridge:${randomUUID()}`)).toBe(1)
      await Bun.sleep(210)
      expect(await take(1)).toBe(1)
    } finally {
      for (const client of clients) client.disconnect()
    }
  },
)
