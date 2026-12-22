// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'

import { MAX_LOADED } from './model'
import { MAX_TURNS, botPackSessions, botPacks, mongoPackStore as store } from './store'

const NOW = new Date('2026-01-01T00:00:00Z')
const A = 'mcp:a'
const B = 'mcp:b'

describe.skipIf(!process.env.TEST_MONGODB_URI)('the real pack store', () => {
  let bot = { botId: '', teamId: 'team-fake', ownerId: 'owner-fake' }
  let session = ''
  const begin = (turn: string, generation = 1, known = [A, B]) =>
    store.beginTurn(bot, session, generation, { turn, known, now: NOW })
  const load = (id: string, rev: number, generation = 1) =>
    store.load(bot, session, generation, { id, rev }, NOW)
  const drop = (id: string, generation = 1) => store.drop(bot, session, generation, id, NOW)
  const pack = async (id: string, generation = 1) =>
    (await store.session(bot, session, generation)).packs.find((entry) => entry.id === id)

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !config.mongoDb.includes('test'))
      throw new Error('Disposable Mongo required')
    await connectDb()
  })
  beforeEach(async () => {
    bot = { ...bot, botId: randomUUID() }
    session = randomUUID()
    await store.saveStates(bot, { [A]: 'catalog', [B]: 'catalog' }, NOW)
  })
  afterEach(async () => {
    await botPacks().deleteMany({ _id: bot.botId })
    await botPackSessions().deleteMany({ botId: bot.botId })
  })
  afterAll(() => closeDb())

  test('turns get one order each, the same one every time, even all at once', async () => {
    const turns = Array.from({ length: 20 }, (_, n) => `t.$${String(n)}`)

    await Promise.all([...turns, ...turns].map((turn) => begin(turn)))
    const { order } = await store.session(bot, session, 1)

    expect(turns.map(order).toSorted((x, y) => x - y)).toEqual(turns.map((_, n) => n + 1))
    expect(order('unknown')).toBe(0)
    await begin('later')
    expect((await begin(turns[0]!)).order('later')).toBe(21)
    expect((await store.session(bot, session, 1)).order(turns[0])).toBe(order(turns[0]))
  })

  test('only the latest turns keep an order, and a forgotten one never gets a load', async () => {
    for (let n = 0; n <= MAX_TURNS; n++) await begin(`t${String(n)}`)
    const { order } = await store.session(bot, session, 1)

    expect(order('t0')).toBe(0)
    expect(order(`t${String(MAX_TURNS)}`)).toBe(MAX_TURNS + 1)
  })

  test('a load is stamped with the latest turn begun, not with the one that asked', async () => {
    await begin('older')
    await begin('newer')
    expect(await load(A, 0)).toBe(true)
    expect(await pack(A)).toEqual({ id: A, rev: 1, since: 2 })
  })

  test('a drop leaves a record even before the load, and the late load is refused', async () => {
    await begin('t1')
    await drop(A)
    expect(await load(A, 0)).toBe(false)
    expect(await pack(A)).toEqual({ id: A, rev: 1, since: 1, dropped: 1 })
    expect(await load(A, 1)).toBe(true)
    expect((await pack(A))?.dropped).toBeUndefined()
  })

  test('a load and a drop of the same pack at once always end dropped', async () => {
    await begin('t1')
    for (let round = 0; round < 25; round++) {
      const rev = (await pack(A))?.rev ?? 0

      await Promise.all(round % 2 ? [load(A, rev), drop(A)] : [drop(A), load(A, rev)])
      expect((await pack(A))?.dropped).toBe(1)
    }
  })

  test('two loads decided on the same reading land once', async () => {
    await begin('t1')
    const landed = await Promise.all([load(A, 0), load(A, 0), load(A, 0)])

    expect(landed.filter(Boolean)).toHaveLength(1)
    expect((await pack(A))?.rev).toBe(1)
  })

  test('different packs never undo each other', async () => {
    await begin('t1')
    await load(A, 0)
    await Promise.all([drop(A), load(B, 0), begin('t2')])
    expect((await pack(A))?.dropped).toBeGreaterThan(0)
    expect((await pack(B))?.dropped).toBeUndefined()
  })

  test('new states void every load, and nothing written late comes back', async () => {
    await begin('t1')
    await load(A, 0)
    await store.saveStates(bot, { [A]: 'catalog' }, NOW)
    expect(await botPackSessions().countDocuments({ botId: bot.botId })).toBe(0)
    expect(await load(A, 1)).toBe(false)
    await begin('t2', 2, [A])
    // The older reading neither writes nor resets the newer one.
    expect((await begin('stale', 1)).order('stale')).toBe(0)
    await drop(A, 1)
    expect(await load(A, 1, 1)).toBe(false)
    expect((await store.session(bot, session, 2)).order('t2')).toBeGreaterThan(0)
    expect((await store.session(bot, session, 1)).packs).toEqual([])
    expect(await pack(A, 2)).toBeUndefined()
  })

  test('a load that races new states never counts under them', async () => {
    await begin('t1')
    await Promise.all([load(A, 0), store.saveStates(bot, { [A]: 'catalog' }, NOW), load(B, 0)])
    await begin('t2', 2)
    expect((await store.session(bot, session, 2)).packs).toEqual([])
  })

  test('a pack the Bot lost is forgotten when a turn begins', async () => {
    await begin('t1')
    await load(A, 0)
    await load(B, 0)
    expect((await begin('t2', 1, [B])).packs.map((entry) => entry.id)).toEqual([B])
  })

  test('the limit holds and never blocks a pack already there', async () => {
    const ids = Array.from({ length: MAX_LOADED }, (_, n) => `mcp:${String(n)}`)

    await begin('t1')
    for (const id of ids) expect(await load(id, 0)).toBe(true)
    expect(await load(A, 0)).toBe(false)
    await drop(ids[0]!)
    expect(await load(ids[0]!, 2)).toBe(true)
  })

  test('another owner of the Bot reads and writes nothing', async () => {
    await begin('t1')
    await load(A, 0)
    const other = { ...bot, ownerId: 'someone-else' }

    expect((await store.session(other, session, 1)).packs).toEqual([])
    expect(await store.load(other, session, 1, { id: B, rev: 0 }, NOW)).toBe(false)
    await store.drop(other, session, 1, A, NOW)
    expect((await pack(A))?.dropped).toBeUndefined()
  })
})
