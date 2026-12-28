import { expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import Redis from 'ioredis'

import { sharedSignals } from './shared'
import { createSignals } from './signals'

const url = process.env.TEST_REDIS_URL

test.skipIf(!url)(
  'independent replicas share short-lived focus and the first exact receipt',
  async () => {
    const clients = [new Redis(url!), new Redis(url!)]
    const replica = (client: Redis) =>
      createSignals(
        Date.now,
        sharedSignals((op) => op(client)),
      )
    const a = replica(clients[0]!)
    const b = replica(clients[1]!)
    const reply = { userId: randomUUID(), teamId: 'team', sessionId: 'chat', seq: 1 }

    try {
      await a.focus(reply.userId, reply.teamId, 'first')
      await b.focus(reply.userId, 'other', 'second')
      const start = await b.start(reply)

      expect(start?.active).toBe(true)
      expect((await a.start({ ...reply, userId: randomUUID() }))?.active).toBe(false)
      await b.focus(reply.userId, 'other', 'first')
      expect((await a.start(reply))?.active).toBe(false)
      await b.read({ ...reply, seq: 2 })
      expect(await a.readAt(reply)).toBeUndefined()
      await b.read(reply)
      const first = await a.readAt(reply)

      expect(first).toBeGreaterThanOrEqual(start!.at)
      await a.read(reply)
      expect(await b.readAt(reply)).toBe(first)
      expect(await a.readAt({ ...reply, teamId: 'other' })).toBeUndefined()
    } finally {
      for (const client of clients) client.disconnect()
    }
  },
)

test('an unavailable signal store is not negative evidence', async () => {
  const signals = createSignals(
    Date.now,
    sharedSignals(async () => null),
  )
  const reply = { userId: 'user', teamId: 'team', sessionId: 'chat', seq: 1 }

  expect(await signals.start(reply)).toBeNull()
  expect(await signals.readAt(reply)).toBeNull()
})
