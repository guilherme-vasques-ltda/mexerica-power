import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'

import { mongoConnectionPolicyStore as store } from './connection-policy-store'
import { defaultGmailGenericDeps, migrateGmailBot } from './gmail-generic'

import type { GmailGenericDeps } from './gmail-generic'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const teamId = new ObjectId().toHexString()
const A = new ObjectId().toHexString()
const B = new ObjectId().toHexString()
const C = new ObjectId().toHexString()
const pair = (botId: string, id: string) => ({ teamId, botId, connection: `personal:${id}` })
const deps = (extra: Partial<GmailGenericDeps> = {}): GmailGenericDeps => ({
  ...defaultGmailGenericDeps,
  accounts: async () => [A, B, C],
  ...extra,
})
const marker = (botId: string) =>
  db()
    .collection<{ _id: string }>('mexerica_gmail_policy_migrations')
    .findOne({ _id: `${teamId}:${botId}` })

describe.skipIf(!mongoEnabled)('moving named Gmail accounts, in MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await db().collection('mexerica_connection_policies').deleteMany({ teamId })
    await db()
      .collection<{ _id: string }>('mexerica_gmail_policy_migrations')
      .deleteMany({ _id: { $regex: `^${teamId}:` } })
    await closeDb()
  })

  test('two migrations of one bot at once: each pair is written once, then marked', async () => {
    const bot = { teamId, botId: 'bot-twice', userId: 'owner' }

    await Promise.all([migrateGmailBot(bot, B, deps()), migrateGmailBot(bot, B, deps())])

    expect(await store.read(pair(bot.botId, A))).toEqual({ mode: 'none', effects: [], revision: 1 })
    expect(await store.read(pair(bot.botId, B))).toEqual({ mode: 'all', effects: [], revision: 1 })
    expect(await store.read(pair(bot.botId, C))).toEqual({ mode: 'none', effects: [], revision: 1 })
    expect(await marker(bot.botId)).not.toBeNull()
  })

  test('a late migration does not undo a choice saved after the first one finished', async () => {
    const bot = { teamId, botId: 'bot-late', userId: 'owner' }
    let started!: () => void
    let resume!: () => void
    const startedLate = new Promise<void>((resolve) => {
      started = resolve
    })
    const resumeLate = new Promise<void>((resolve) => {
      resume = resolve
    })
    let attempts = 0
    // The late one reads inside its transaction, then waits while the other one finishes and
    // the owner opens C. Its old reading must not win.
    const late = migrateGmailBot(
      bot,
      B,
      deps({
        once: (key, body) =>
          defaultGmailGenericDeps.once(key, async (tx) => {
            if (attempts++ === 0) {
              await tx.read(pair(bot.botId, C))
              started()
              await resumeLate
            }
            await body(tx)
          }),
      }),
    )

    await startedLate
    await migrateGmailBot(bot, B, deps())
    const opened = await store.save(pair(bot.botId, C), { mode: 'all', effects: [] }, 1, 'owner')

    expect(opened?.revision).toBe(2)
    resume()
    await late

    expect(await store.read(pair(bot.botId, C))).toEqual({ mode: 'all', effects: [], revision: 2 })
    expect(await store.read(pair(bot.botId, A))).toEqual({ mode: 'none', effects: [], revision: 1 })
    expect(await store.read(pair(bot.botId, B))).toEqual({ mode: 'all', effects: [], revision: 1 })
  })

  test('a write that loses its revision leaves nothing written and no marker', async () => {
    const bot = { teamId, botId: 'bot-lost', userId: 'owner' }

    await store.save(pair(bot.botId, C), { mode: 'all', effects: [] }, 0, 'owner')
    const lost = migrateGmailBot(
      bot,
      B,
      deps({
        once: (key, body) =>
          defaultGmailGenericDeps.once(key, (tx) =>
            body({
              ...tx,
              read: async (p) => (await tx.read(p)) && { mode: 'all', effects: [], revision: 7 },
            }),
          ),
      }),
    )

    await expect(lost).rejects.toThrow()
    expect(await store.read(pair(bot.botId, A))).toBeNull()
    expect(await store.read(pair(bot.botId, B))).toBeNull()
    expect(await store.read(pair(bot.botId, C))).toEqual({ mode: 'all', effects: [], revision: 1 })
    expect(await marker(bot.botId)).toBeNull()
  })
})
