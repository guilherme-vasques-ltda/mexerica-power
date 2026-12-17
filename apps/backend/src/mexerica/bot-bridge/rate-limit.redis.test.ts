import { randomUUID } from 'node:crypto'
import { expect, test } from 'bun:test'
import Redis from 'ioredis'

import { consumeMcpSlotScript } from './rate-limit'

test.skipIf(!process.env.TEST_REDIS_SOCKET)(
  'two clients share one MCP burst and recover at five requests per second',
  async () => {
    const path = process.env.TEST_REDIS_SOCKET!
    const clients = [new Redis({ path }), new Redis({ path })] as const
    const key = `test:grok-bridge:${randomUUID()}`
    const take = (i: number) => clients[i % 2 === 0 ? 0 : 1].eval(consumeMcpSlotScript, 1, key)

    try {
      await Promise.all(clients.map((client) => client.ping()))
      const results = await Promise.all(Array.from({ length: 32 }, (_, index) => take(index)))

      expect(results.filter((result) => result === 1)).toHaveLength(16)
      expect(results.filter((result) => result === 0)).toHaveLength(16)
      await Bun.sleep(210)
      expect(await take(1)).toBe(1)
    } finally {
      for (const client of clients) client.disconnect()
    }
  },
)
