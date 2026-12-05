import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'

import { deleteAllVoiceKeys, mongoVoiceKeyStore } from './key-store'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const person = new ObjectId().toHexString()
const secret = { v: 1, alg: 'A256GCM', keyId: 'k', iv: 'i', authTag: 't', ciphertext: 'c' } as const

describe.skipIf(!mongoEnabled)('voice keys with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await db()
      .collection('mexerica_voice_keys')
      .deleteMany({ userId: new ObjectId(person) })
    await db()
      .collection('mexerica_transcription_keys')
      .deleteMany({ userId: new ObjectId(person) })
    await db()
      .collection('mexerica_voice_counters')
      .deleteMany({ _id: { $regex: `^key-check:${person}:` } } as never)
    await closeDb()
  })

  test('one key per person and provider, replaced in place and removed', async () => {
    const store = mongoVoiceKeyStore()
    const at = new Date('2026-12-05T12:00:00Z')
    const entry = {
      userId: person,
      provider: 'openai' as const,
      secret,
      revision: 'r1',
      last4: 'WXYZ',
      status: 'ok' as const,
      checkedAt: at,
      updatedAt: at,
    }

    await store.put(entry)
    await store.put({ ...entry, last4: 'ABCD' })
    expect(await store.list(person)).toEqual([{ ...entry, last4: 'ABCD' }])
    expect(await store.mark(person, 'openai', 'r1', 'invalid', at)).toBe(true)
    expect((await store.get(person, 'openai'))?.status).toBe('invalid')
    expect(await store.mark(person, 'openai', 'r0', 'ok', at)).toBe(false)
    expect((await store.get(person, 'openai'))?.status).toBe('invalid')
    expect(await store.remove(person, 'openai')).toBe(true)
    expect(await store.list(person)).toEqual([])
  })

  test('the check budget holds when checks arrive at once', async () => {
    const store = mongoVoiceKeyStore()
    const results = await Promise.all(
      Array.from({ length: 12 }, () => store.reserve(`key-check:${person}`, 5, 60 * 60 * 1000)),
    )

    expect(results.filter(Boolean)).toHaveLength(5)
  })

  test('deleting an account removes its transcription keys too, even ones a newer server saved', async () => {
    const owner = new ObjectId(person)
    const doc = { userId: owner, secret, revision: 'r', last4: 'WXYZ', status: 'ok' }

    await db()
      .collection('mexerica_voice_keys')
      .insertOne({ ...doc, provider: 'openai' })
    await db()
      .collection('mexerica_transcription_keys')
      .insertOne({ ...doc, provider: 'mamute' })
    await deleteAllVoiceKeys(person)
    expect(await db().collection('mexerica_voice_keys').countDocuments({ userId: owner })).toBe(0)
    expect(
      await db().collection('mexerica_transcription_keys').countDocuments({ userId: owner }),
    ).toBe(0)
  })
})
