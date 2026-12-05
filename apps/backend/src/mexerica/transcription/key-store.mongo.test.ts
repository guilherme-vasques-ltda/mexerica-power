import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { decryptLinearSecret, encryptLinearSecret } from '@/lib/byos/secrets'
import { rewrapByokSecrets } from '@/lib/byos/rewrap'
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

  test('a candidate is unreadable; confirmed, it replaces the key in use', async () => {
    const store = mongoTranscriptionKeyStore()
    const first = key('rev-1', '2026-12-05T12:00:00Z')
    const second = key('rev-2', '2026-12-05T12:05:00Z')
    const expiresAt = later()

    await store.put(first)
    await store.stage(second, expiresAt)
    expect(await store.get(person, 'mamute')).toEqual(first)
    expect(await store.list(person)).toEqual([first])
    expect(await store.mark(person, 'mamute', 'rev-2', 'invalid', new Date())).toBe(false)
    const [staged] = await keysOf()

    expect(staged?.revision).toBe('rev-1')
    expect(staged?.candidate?.revision).toBe('rev-2')
    expect(staged?.candidate?.expiresAt).toEqual(expiresAt)
    expect(staged).not.toHaveProperty('expiresAt')
    const ttl = (await db().collection('mexerica_transcription_keys').indexes()).find(
      (index) => index.key.expiresAt === 1,
    )

    expect(ttl?.expireAfterSeconds).toBe(0)
    expect(await store.confirm(person, 'mamute', 'rev-0')).toBe(false)
    expect(await store.confirm(person, 'mamute', 'rev-2')).toBe(true)
    expect(await store.get(person, 'mamute')).toEqual(second)
    const left = await keysOf()

    expect(left.map((doc) => doc.revision)).toEqual(['rev-2'])
    expect(left[0]).not.toHaveProperty('candidate')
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

  test('a first key waits in a document the database drops if the save never completes', async () => {
    const store = mongoTranscriptionKeyStore()
    const expiresAt = later()

    await store.stage(key('rev-0', '2026-12-05T11:00:00Z'), expiresAt)
    expect(await store.get(person, 'mamute')).toBeNull()
    const [doc] = await keysOf()

    expect(doc?.expiresAt).toEqual(expiresAt)
    const retried = new Date(expiresAt.getTime() + 60_000)

    await store.stage({ ...key('rev-00', '2026-12-05T11:01:00Z'), last4: '$abc' }, retried)
    const [again] = await keysOf()

    expect(again?.expiresAt).toEqual(retried)
    expect(again?.candidate?.last4).toBe('$abc')
    expect(await store.confirm(person, 'mamute', 'rev-00')).toBe(true)
    expect(await keysOf()).toMatchObject([{ revision: 'rev-00', last4: '$abc' }])
    expect((await keysOf())[0]).not.toHaveProperty('expiresAt')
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

  test('two saves racing leave exactly one saved key: the superseded candidate cannot confirm', async () => {
    const store = mongoTranscriptionKeyStore()
    const at = '2026-12-05T15:00:00Z'

    await store.stage(key('rev-A', at), later())
    await store.stage(key('rev-B', at), later())
    expect(await store.confirm(person, 'mamute', 'rev-B')).toBe(true)
    expect(await store.confirm(person, 'mamute', 'rev-A')).toBe(false)
    let docs = await keysOf()

    expect(docs).toHaveLength(1)
    expect(docs[0]?.revision).toBe('rev-B')
    expect(docs[0]).not.toHaveProperty('candidate')
    expect(docs[0]).not.toHaveProperty('expiresAt')

    await store.stage(key('rev-C', at), later())
    await store.stage(key('rev-D', at), later())
    const results = await Promise.all([
      store.confirm(person, 'mamute', 'rev-C'),
      store.confirm(person, 'mamute', 'rev-D'),
    ])

    expect(results).toEqual([false, true])
    docs = await keysOf()
    expect(docs).toHaveLength(1)
    expect(docs[0]?.revision).toBe('rev-D')
    expect(await store.get(person, 'mamute')).toEqual(key('rev-D', at))
    await store.remove(person, 'mamute')
  })

  test('a candidate left by a save that never completed goes on the next read', async () => {
    let now = new Date('2026-12-05T16:00:00Z')
    const store = mongoTranscriptionKeyStore(() => now)
    const first = key('rev-E', '2026-12-05T16:00:00Z')

    await store.put(first)
    await store.stage(key('rev-F', '2026-12-05T16:01:00Z'), new Date('2026-12-05T16:11:00Z'))
    now = new Date('2026-12-05T16:12:00Z')
    expect(await store.get(person, 'mamute')).toEqual(first)
    const docs = await keysOf()

    expect(docs).toHaveLength(1)
    expect(docs[0]).not.toHaveProperty('candidate')
    expect(await store.confirm(person, 'mamute', 'rev-F')).toBe(false)
    await store.remove(person, 'mamute')
  })

  test('an expired candidate cannot be confirmed and the sweep drops it without any read', async () => {
    let now = new Date('2026-12-05T17:00:00Z')
    const store = mongoTranscriptionKeyStore(() => now)
    const first = key('rev-G', '2026-12-05T17:00:00Z')

    await store.put(first)
    await store.stage(key('rev-H', '2026-12-05T17:01:00Z'), new Date('2026-12-05T17:11:00Z'))
    now = new Date('2026-12-05T17:12:00Z')
    expect(await store.confirm(person, 'mamute', 'rev-H')).toBe(false)
    await store.sweep()
    const docs = await keysOf()

    expect(docs).toHaveLength(1)
    expect(docs[0]?.revision).toBe('rev-G')
    expect(docs[0]).not.toHaveProperty('candidate')
    await store.remove(person, 'mamute')
  })

  test('a candidate staged before a key rotation is promoted under the new master key', async () => {
    const OLD = 'bb'.repeat(32)
    const NEW = 'aa'.repeat(32)
    const saved = { ...process.env }

    try {
      process.env.LINEAR_TOKEN_ENCRYPTION_KEY = OLD
      delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY_PREVIOUS
      const store = mongoTranscriptionKeyStore()

      await store.stage(
        { ...key('rev-R', '2026-12-05T18:00:00Z'), secret: encryptLinearSecret('rotated-key') },
        later(),
      )
      process.env.LINEAR_TOKEN_ENCRYPTION_KEY = NEW
      process.env.LINEAR_TOKEN_ENCRYPTION_KEY_PREVIOUS = OLD
      await rewrapByokSecrets({ dryRun: false })
      delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY_PREVIOUS
      expect(await store.confirm(person, 'mamute', 'rev-R')).toBe(true)
      const stored = await store.get(person, 'mamute')

      expect(decryptLinearSecret(stored!.secret)).toBe('rotated-key')
      await store.remove(person, 'mamute')
    } finally {
      for (const name of ['LINEAR_TOKEN_ENCRYPTION_KEY', 'LINEAR_TOKEN_ENCRYPTION_KEY_PREVIOUS']) {
        if (saved[name] === undefined) delete process.env[name]
        else process.env[name] = saved[name]
      }
    }
  })
})
