import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'

import { sweepErasedVoicePreferences, VOICE_TEAM_DATA } from '../team-data/voice-data'

import { botVoiceCollection, mongoBotVoiceStore } from './bot-voice-store'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const id = () => new ObjectId().toHexString()
const maker = id()
const other = id()
const leaving = id()
const team = id()
const otherTeam = id()
const bot = (name: string) => `${name}-${crypto.randomUUID()}`
const [first, second, third, far, late, swept] = [
  'first',
  'second',
  'third',
  'far',
  'late',
  'swept',
].map(bot) as [string, string, string, string, string, string]
const quiet = { mode: 'default' as const, speaks: false }
const speaks = { mode: 'default' as const, speaks: true }
const entry = VOICE_TEAM_DATA.find((data) => data.collection === 'mexerica_bot_voice')
const receipts = () => db().collection<{ _id: string; erasedAt: Date }>('mexerica_data_erasures')

describe.skipIf(!mongoEnabled)('Bot voices with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await botVoiceCollection().deleteMany({
      _id: { $in: [first, second, third, far, late, swept] },
    })
    await receipts().deleteOne({ _id: `account:${leaving}` })
    await closeDb()
  })

  test('one choice per Bot, replaced on each save and read in a batch', async () => {
    const store = mongoBotVoiceStore(() => Promise.resolve(false))

    await store.save({ botId: first, teamId: team, userId: maker }, speaks)
    await store.save({ botId: first, teamId: team, userId: maker }, quiet)
    await store.save({ botId: second, teamId: team, userId: other }, speaks)
    expect(await store.saved([first, second, third])).toEqual(
      new Map<string, unknown>([
        [first, quiet],
        [second, speaks],
      ]),
    )
  })

  test("the maker's account deletion takes their Bots' voices, and only theirs", async () => {
    const store = mongoBotVoiceStore(() => Promise.resolve(false))

    await store.save({ botId: third, teamId: team, userId: maker }, quiet)
    await entry?.eraseAccount?.(maker)
    expect([...(await store.saved([first, second, third])).keys()]).toEqual([second])
  })

  test("a team's deletion takes its Bots' voices, and only its own", async () => {
    const store = mongoBotVoiceStore(() => Promise.resolve(false))

    await store.save({ botId: far, teamId: otherTeam, userId: other }, quiet)
    await entry?.eraseTeam?.(team)
    expect([...(await store.saved([second, far])).keys()]).toEqual([far])
  })

  test('a save while the account deletion is asked for removes itself', async () => {
    const store = mongoBotVoiceStore((userId) => Promise.resolve(userId === leaving))

    await expect(
      store.save({ botId: late, teamId: team, userId: leaving }, quiet),
    ).rejects.toMatchObject({ code: 'account_deletion_pending' })
    expect((await store.saved([late])).size).toBe(0)
  })

  test("a save that outlived the account's receipt is taken back by the sweep", async () => {
    await botVoiceCollection().insertOne({
      _id: swept,
      teamId: team,
      userId: leaving,
      choice: quiet,
      updatedAt: new Date(),
    })
    await receipts().insertOne({ _id: `account:${leaving}`, erasedAt: new Date() })
    await sweepErasedVoicePreferences()
    expect(await botVoiceCollection().countDocuments({ _id: swept })).toBe(0)
  })
})
