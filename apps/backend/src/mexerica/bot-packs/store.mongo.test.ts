// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { expect, test } from 'bun:test'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'

import { BOT_PACK_SESSIONS_COLLECTION, botPackSessions, botPacks, mongoPackStore } from './store'

const NOW = new Date('2026-01-01T00:00:00Z')

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'the real store keeps generations, concurrent drops and saves consistent',
  async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !config.mongoDb.includes('test'))
      throw new Error('Disposable Mongo required')
    await connectDb()
    const bot = { botId: randomUUID(), teamId: 'team-fake', ownerId: 'owner-fake' }
    const session = randomUUID()

    try {
      expect(BOT_PACK_SESSIONS_COLLECTION).toBe('mexerica_bot_pack_sessions')

      await mongoPackStore.saveStates(bot, { 'mcp:a': 'catalog' }, NOW)
      const first = (await mongoPackStore.bot(bot)).generation

      expect(first).toBe(1)

      await mongoPackStore.load(bot, session, first, { id: 'mcp:a', since: 't1' }, NOW)
      await mongoPackStore.load(bot, session, first, { id: 'mcp:b', since: 't1' }, NOW)
      expect(await mongoPackStore.loaded(bot, session, first)).toHaveLength(2)

      await Promise.all([
        mongoPackStore.drop(bot, session, first, 'mcp:a', 't2', NOW),
        mongoPackStore.drop(bot, session, first, 'mcp:a', 't2', NOW),
        mongoPackStore.drop(bot, session, first, 'mcp:b', 't2', NOW),
      ])
      const dropped = await mongoPackStore.loaded(bot, session, first)

      expect(dropped.map((entry) => entry.dropTurn)).toEqual(['t2', 't2'])
      expect(await botPackSessions().countDocuments({ botId: bot.botId })).toBe(2)

      await Promise.all([
        mongoPackStore.saveStates(bot, { 'mcp:a': 'off' }, NOW),
        mongoPackStore.load(bot, session, first, { id: 'mcp:c', since: 't3' }, NOW),
        mongoPackStore.saveStates(bot, { 'mcp:a': 'catalog', 'mcp:b': 'off' }, NOW),
      ])
      const now = await mongoPackStore.bot(bot)

      expect(now.generation).toBe(3)
      expect([
        JSON.stringify({ 'mcp:a': 'off' }),
        JSON.stringify({ 'mcp:a': 'catalog', 'mcp:b': 'off' }),
      ]).toContain(JSON.stringify(now.states))

      await mongoPackStore.load(bot, session, now.generation, { id: 'mcp:a', since: 't4' }, NOW)
      await mongoPackStore.saveStates(bot, { 'mcp:a': 'catalog' }, NOW)
      const latest = (await mongoPackStore.bot(bot)).generation

      expect(latest).toBe(4)
      expect(await mongoPackStore.loaded(bot, session, now.generation)).toHaveLength(0)

      await Promise.all([
        mongoPackStore.load(bot, session, first, { id: 'mcp:a', since: 'old' }, NOW),
        mongoPackStore.saveStates(bot, { 'mcp:a': 'catalog' }, NOW),
      ])
      const after = (await mongoPackStore.bot(bot)).generation

      expect(after).toBe(5)
      expect(await mongoPackStore.loaded(bot, session, first)).toHaveLength(0)

      await Promise.all([
        mongoPackStore.load(bot, session, after + 1, { id: 'mcp:a', since: 't6' }, NOW),
        mongoPackStore.saveStates(bot, { 'mcp:a': 'catalog' }, NOW),
      ])
      expect(await mongoPackStore.loaded(bot, session, after + 1)).toHaveLength(1)
    } finally {
      await botPacks().deleteMany({ _id: bot.botId })
      await botPackSessions().deleteMany({ botId: bot.botId })
      await closeDb()
    }
  },
)
