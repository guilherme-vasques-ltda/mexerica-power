import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'

import {
  accountDeletionRequested,
  deleteAllVoiceKeys,
  mongoVoiceKeyStore,
  transcriptionKeyCollection,
} from './key-store'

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
      .collection('account_deletion_requests')
      .deleteOne({ _id: person } as never)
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

  test('a staged key is unreadable, expires on its own and becomes the saved key only when confirmed', async () => {
    const store = mongoVoiceKeyStore(transcriptionKeyCollection)
    const at = new Date('2026-12-05T12:00:00Z')
    const entry = {
      userId: person,
      provider: 'mamute' as const,
      secret,
      revision: 's1',
      last4: 'WXYZ',
      status: 'ok' as const,
      checkedAt: at,
      updatedAt: at,
    }
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000)

    await store.stage(entry, expiresAt)
    expect(await store.get(person, 'mamute')).toBeNull()
    expect(await store.list(person)).toEqual([])
    expect(await store.mark(person, 'mamute', 's1', 'invalid', at)).toBe(false)
    const raw = await transcriptionKeyCollection().findOne({ userId: new ObjectId(person) })

    expect(raw?.pending).toBe(true)
    expect(raw?.expiresAt).toEqual(expiresAt)
    const ttl = (await transcriptionKeyCollection().indexes()).find(
      (index) => index.key.expiresAt === 1,
    )

    expect(ttl?.expireAfterSeconds).toBe(0)
    expect(await store.confirm(person, 'mamute', 's0')).toBe(false)
    expect(await store.confirm(person, 'mamute', 's1')).toBe(true)
    expect(await store.get(person, 'mamute')).toEqual(entry)
    const confirmed = await transcriptionKeyCollection().findOne({ userId: new ObjectId(person) })

    expect(confirmed).not.toHaveProperty('pending')
    expect(confirmed).not.toHaveProperty('expiresAt')
    await store.remove(person, 'mamute')
  })

  test('an account deletion between staging and confirming leaves no key, staged or saved', async () => {
    const store = mongoVoiceKeyStore(transcriptionKeyCollection)
    const at = new Date('2026-12-05T12:00:00Z')

    await store.stage(
      {
        userId: person,
        provider: 'mamute',
        secret,
        revision: 's2',
        last4: 'WXYZ',
        status: 'ok',
        checkedAt: at,
        updatedAt: at,
      },
      new Date(Date.now() + 10 * 60 * 1000),
    )
    await db()
      .collection('account_deletion_requests')
      .insertOne({ _id: person, status: 'requested' } as never)
    await deleteAllVoiceKeys(person)
    expect(await accountDeletionRequested(person)).toBe(true)
    expect(await store.confirm(person, 'mamute', 's2')).toBe(false)
    expect(
      await transcriptionKeyCollection().countDocuments({ userId: new ObjectId(person) }),
    ).toBe(0)
  })
})
