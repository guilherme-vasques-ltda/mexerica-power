import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'

import { sweepErasedVoicePreferences, VOICE_TEAM_DATA } from '../team-data/voice-data'

import { accountDeletionRequested } from './key-store'
import { mongoSpeechChoiceStore, voicePreferenceCollection } from './speech-voices'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const person = new ObjectId().toHexString()
const other = new ObjectId().toHexString()
const leaving = new ObjectId().toHexString()
const gone = new ObjectId().toHexString()
const stopped = new ObjectId().toHexString()
const receipts = () => db().collection<{ _id: string; erasedAt: Date }>('mexerica_data_erasures')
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
    await voicePreferenceCollection().deleteMany({
      _id: { $in: [person, other, leaving, gone, stopped] },
    })
    await requests().deleteMany({ _id: { $in: [leaving, gone, stopped] } })
    await receipts().deleteOne({ _id: `account:${stopped}` })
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

  test('a save the erasure overtakes, pending or completed, never outlives the receipt', async () => {
    for (const [userId, status] of [
      [leaving, 'pending'],
      [gone, 'completed'],
    ] as const) {
      // The account's deletion is asked for, erased and closed while the save is between its
      // write and its check, the window a check made only before writing would miss.
      const writtenAtCheck: number[] = []
      const store = mongoSpeechChoiceStore(async (id) => {
        writtenAtCheck.push(await voicePreferenceCollection().countDocuments({ _id: id }))
        await requests().insertOne({ _id: id, status, dueAt: new Date() })
        await erase(id)

        return accountDeletionRequested(id)
      })

      await expect(
        store.save(userId, 'openai', { model: 'gpt-4o-mini-tts', voice: 'cedar' }),
      ).rejects.toMatchObject({ status: 409, code: 'account_deletion_pending' })
      expect(writtenAtCheck).toEqual([1])
      expect(await voicePreferenceCollection().countDocuments({ _id: userId })).toBe(0)
    }
  })

  test('a save that stops after its write is taken back once the receipt is final', async () => {
    // The erasure finished before the late write landed, and the save stopped before its check.
    await requests().insertOne({ _id: stopped, status: 'completed', dueAt: new Date() })
    await erase(stopped)
    const store = mongoSpeechChoiceStore(() => Promise.reject(new Error('stopped')))

    await expect(store.save(stopped, 'xai', { model: null, voice: 'ara' })).rejects.toThrow(
      'stopped',
    )
    expect(await voicePreferenceCollection().countDocuments({ _id: stopped })).toBe(1)
    await receipts().insertOne({ _id: `account:${stopped}`, erasedAt: new Date() })
    await mongoSpeechChoiceStore().save(other, 'google', {
      model: 'gemini-3.8-flash-tts',
      voice: 'Kore',
    })
    await sweepErasedVoicePreferences()
    expect(await voicePreferenceCollection().countDocuments({ _id: stopped })).toBe(0)
    expect(await store.saved(other)).toMatchObject({ google: { voice: 'Kore' } })
  })
})
