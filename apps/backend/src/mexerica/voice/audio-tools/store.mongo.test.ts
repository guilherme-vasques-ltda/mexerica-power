import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'

import { sweepErasedVoicePreferences, VOICE_TEAM_DATA } from '../../team-data/voice-data'

import { AUDIO_CHOICE_OFF } from './choice'
import {
  audioChoiceCollection,
  audioUsageCollection,
  mongoAudioToolsStore,
  mongoAudioUsageStore,
} from './store'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const id = () => new ObjectId().toHexString()
const maker = id()
const other = id()
const leaving = id()
const team = id()
const otherTeam = id()
const bot = () => `audio-bot-${crypto.randomUUID()}`
const [first, second, far] = [bot(), bot(), bot()]
const day = '2026-12-18'
const on = { ...AUDIO_CHOICE_OFF, enabled: true, bots: { mode: 'all' as const, except: [] } }
const entry = (name: string) => VOICE_TEAM_DATA.find((data) => data.collection === name)
const receipts = () => db().collection<{ _id: string; erasedAt: Date }>('mexerica_data_erasures')

describe.skipIf(!mongoEnabled)('audio tools with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await audioChoiceCollection().deleteMany({ userId: { $in: [maker, other, leaving] } })
    await audioUsageCollection().deleteMany({ botId: { $in: [first, second, far] } })
    await receipts().deleteOne({ _id: `account:${leaving}` })
    await closeDb()
  })

  test('a choice is kept per person and service, and read back off when unsaved', async () => {
    const store = mongoAudioToolsStore(() => Promise.resolve(false))

    expect(await store.read(maker, 'elevenlabs')).toEqual(AUDIO_CHOICE_OFF)
    await store.save(maker, 'elevenlabs', on)
    expect(await store.read(maker, 'elevenlabs')).toEqual(on)
    expect(await store.read(other, 'elevenlabs')).toEqual(AUDIO_CHOICE_OFF)
  })

  test('the daily limit holds, and a failed call gives its slot back', async () => {
    const usage = mongoAudioUsageStore()
    const owner = { botId: first, teamId: team, payerUserId: maker }

    expect(await usage.reserve(owner, day, 2)).toBe(true)
    await usage.settle(first, day, 'speech', true)
    expect(await usage.reserve(owner, day, 2)).toBe(true)
    await usage.settle(first, day, 'speech', false)
    expect(await usage.reserve(owner, day, 2)).toBe(true)
    await usage.settle(first, day, 'clean_audio', true)
    expect(await usage.reserve(owner, day, 2)).toBe(false)
    expect(await audioUsageCollection().findOne({ _id: `${first}:${day}` })).toMatchObject({
      count: 2,
      byTool: { speech: 1, clean_audio: 1 },
      payerUserId: maker,
      teamId: team,
    })
  })

  test("a team's deletion takes its Bots' usage, and only its own", async () => {
    const usage = mongoAudioUsageStore()

    await usage.reserve({ botId: far, teamId: otherTeam, payerUserId: other }, day, 5)
    await entry('mexerica_voice_audio_usage')?.eraseTeam?.(team)
    expect(await audioUsageCollection().countDocuments({ botId: { $in: [first, far] } })).toBe(1)
  })

  test("an account's deletion takes its choices and what its key paid, and only those", async () => {
    const usage = mongoAudioUsageStore()

    await usage.reserve({ botId: second, teamId: team, payerUserId: maker }, day, 5)
    await mongoAudioToolsStore(() => Promise.resolve(false)).save(other, 'elevenlabs', on)
    await entry('mexerica_voice_audio_tools')?.eraseAccount?.(maker)
    await entry('mexerica_voice_audio_usage')?.eraseAccount?.(maker)
    expect(await audioChoiceCollection().countDocuments({ userId: maker })).toBe(0)
    expect(await audioUsageCollection().countDocuments({ payerUserId: maker })).toBe(0)
    expect(await audioChoiceCollection().countDocuments({ userId: other })).toBe(1)
  })

  test('a save while the account deletion is asked for removes itself, and the sweep takes a late one', async () => {
    const store = mongoAudioToolsStore((userId) => Promise.resolve(userId === leaving))

    await expect(store.save(leaving, 'elevenlabs', on)).rejects.toMatchObject({
      code: 'account_deletion_pending',
    })
    expect(await audioChoiceCollection().countDocuments({ userId: leaving })).toBe(0)
    await audioChoiceCollection().insertOne({
      _id: `${leaving}:elevenlabs`,
      userId: leaving,
      service: 'elevenlabs',
      choice: on,
      updatedAt: new Date(),
    })
    await receipts().insertOne({ _id: `account:${leaving}`, erasedAt: new Date() })
    await sweepErasedVoicePreferences()
    expect(await audioChoiceCollection().countDocuments({ userId: leaving })).toBe(0)
  })
})
