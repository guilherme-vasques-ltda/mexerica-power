import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'

import { VOICE_TEAM_DATA } from '../team-data/voice-data'

import { mongoSpeechChoiceStore, voicePreferenceCollection } from './speech-voices'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const person = new ObjectId().toHexString()
const other = new ObjectId().toHexString()
const leaving = new ObjectId().toHexString()
const gone = new ObjectId().toHexString()
const requests = () =>
  db().collection<{ _id: string; status: string; dueAt: Date }>('account_deletion_requests')
const erase = (userId: string) =>
  VOICE_TEAM_DATA.find((data) => data.collection === 'mexerica_voice_preferences')?.eraseAccount?.(
    userId,
  )

describe.skipIf(!mongoEnabled)('read-aloud choices with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await voicePreferenceCollection().deleteMany({ _id: { $in: [person, other, leaving, gone] } })
    await requests().deleteMany({ _id: { $in: [leaving, gone] } })
    await closeDb()
  })

  test('one choice per provider, kept apart per person and gone with the account', async () => {
    const store = mongoSpeechChoiceStore()

    expect(await store.saved(person)).toEqual({})
    await store.save(person, 'openai', { model: 'gpt-4o-mini-tts', voice: 'cedar' })
    await store.save(person, 'xai', { model: null, voice: 'ara' })
    await store.save(person, 'xai', { model: null, voice: 'leo' })
    await store.save(other, 'xai', { model: null, voice: 'rex' })
    expect(await store.saved(person)).toEqual({
      openai: { model: 'gpt-4o-mini-tts', voice: 'cedar' },
      xai: { model: null, voice: 'leo' },
    })

    await erase(person)
    expect(await store.saved(person)).toEqual({})
    expect(await store.saved(other)).toEqual({ xai: { model: null, voice: 'rex' } })
  })

  test('a save already under way when the account is erased never outlives the receipt', async () => {
    const store = mongoSpeechChoiceStore()

    await requests().insertOne({ _id: leaving, status: 'pending', dueAt: new Date() })
    await requests().insertOne({ _id: gone, status: 'pending', dueAt: new Date() })
    await erase(leaving)
    await erase(gone)
    await requests().updateOne({ _id: gone }, { $set: { status: 'completed' } })

    for (const userId of [leaving, gone]) {
      await expect(
        store.save(userId, 'openai', { model: 'gpt-4o-mini-tts', voice: 'cedar' }),
      ).rejects.toMatchObject({ status: 409, code: 'account_deletion_pending' })
      expect(await voicePreferenceCollection().countDocuments({ _id: userId })).toBe(0)
    }
  })
})
