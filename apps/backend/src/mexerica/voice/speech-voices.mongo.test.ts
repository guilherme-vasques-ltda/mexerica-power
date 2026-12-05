import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'

import { VOICE_TEAM_DATA } from '../team-data/voice-data'

import { mongoSpeechChoiceStore, voicePreferenceCollection } from './speech-voices'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const person = new ObjectId().toHexString()
const other = new ObjectId().toHexString()

describe.skipIf(!mongoEnabled)('read-aloud choices with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await voicePreferenceCollection().deleteMany({ _id: { $in: [person, other] } })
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

    const entry = VOICE_TEAM_DATA.find((data) => data.collection === 'mexerica_voice_preferences')

    await entry?.eraseAccount?.(person)
    expect(await store.saved(person)).toEqual({})
    expect(await store.saved(other)).toEqual({ xai: { model: null, voice: 'rex' } })
  })
})
