import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'
import { accountDeletionRequested, deleteAllVoiceKeys } from '@/mexerica/voice/key-store'

import { mongoTranscriptionKeyStore } from './key-store'

import type { StoredVoiceKey } from '@/mexerica/voice/keys'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const person = new ObjectId().toHexString()
const secret = { v: 1, alg: 'A256GCM', keyId: 'k', iv: 'i', authTag: 't', ciphertext: 'c' } as const
const keysOf = () =>
  db()
    .collection('mexerica_transcription_keys')
    .find({ userId: new ObjectId(person) })
    .toArray()
const later = () => new Date(Date.now() + 10 * 60 * 1000)

function key(revision: string, at: string): StoredVoiceKey {
  return {
    userId: person,
    provider: 'mamute',
    secret,
    revision,
    last4: revision.slice(-4).padStart(4, 'X'),
    status: 'ok',
    checkedAt: new Date(at),
    updatedAt: new Date(at),
  }
}

describe.skipIf(!mongoEnabled)('transcription keys with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await deleteAllVoiceKeys(person)
    await db()
      .collection('account_deletion_requests')
      .deleteOne({ _id: person } as never)
    await closeDb()
  })

  test('a candidate is unreadable and expires on its own; confirmed, it replaces the key in use', async () => {
    const store = mongoTranscriptionKeyStore()
    const first = key('rev-1', '2026-12-05T12:00:00Z')
    const second = key('rev-2', '2026-12-05T12:05:00Z')
    const expiresAt = later()

    await store.put(first)
    await store.stage(second, expiresAt)
    expect(await store.get(person, 'mamute')).toEqual(first)
    expect(await store.list(person)).toEqual([first])
    expect(await store.mark(person, 'mamute', 'rev-2', 'invalid', new Date())).toBe(false)
    const candidate = (await keysOf()).find((doc) => doc.revision === 'rev-2')

    expect(candidate?.pending).toBe(true)
    expect(candidate?.expiresAt).toEqual(expiresAt)
    const ttl = (await db().collection('mexerica_transcription_keys').indexes()).find(
      (index) => index.key.expiresAt === 1,
    )

    expect(ttl?.expireAfterSeconds).toBe(0)
    expect(await store.confirm(person, 'mamute', 'rev-0')).toBe(false)
    expect(await store.confirm(person, 'mamute', 'rev-2')).toBe(true)
    expect(await store.get(person, 'mamute')).toEqual(second)
    const left = await keysOf()

    expect(left.map((doc) => doc.revision)).toEqual(['rev-2'])
    expect(left[0]).not.toHaveProperty('pending')
    expect(left[0]).not.toHaveProperty('expiresAt')
    expect(await store.remove(person, 'mamute')).toBe(true)
    expect(await keysOf()).toEqual([])
  })

  test('a replacement cut short before its confirmation keeps the previous key usable', async () => {
    const store = mongoTranscriptionKeyStore()
    const first = key('rev-3', '2026-12-05T13:00:00Z')

    await store.put(first)
    await store.stage(key('rev-4', '2026-12-05T13:05:00Z'), later())
    // The server stops here: no confirmation ever comes.
    expect(await store.get(person, 'mamute')).toEqual(first)
    expect(
      await store.mark(person, 'mamute', 'rev-3', 'ok', new Date('2026-12-05T13:10:00Z')),
    ).toBe(true)
    await store.remove(person, 'mamute')
  })

  test('an account deletion between staging and confirming leaves no key, candidate or saved', async () => {
    const store = mongoTranscriptionKeyStore()

    await store.put(key('rev-5', '2026-12-05T14:00:00Z'))
    await store.stage(key('rev-6', '2026-12-05T14:05:00Z'), later())
    await db()
      .collection('account_deletion_requests')
      .insertOne({ _id: person, status: 'requested' } as never)
    await deleteAllVoiceKeys(person)
    expect(await accountDeletionRequested(person)).toBe(true)
    expect(await store.confirm(person, 'mamute', 'rev-6')).toBe(false)
    expect(await keysOf()).toEqual([])
  })
})
