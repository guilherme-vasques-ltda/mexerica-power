import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'
import { users } from '@/lib/identity/shared'

import {
  emailVerified,
  hasMexericaAiAccess,
  mexericaAiAccessGrants,
  mexericaAiAllowed,
} from './ai-gateway-account'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const [signedUp, google, bootstrapped, deleted] = [
  new ObjectId(),
  new ObjectId(),
  new ObjectId(),
  new ObjectId(),
]
const ids = [signedUp, google, bootstrapped, deleted]
const grants = mexericaAiAccessGrants

describe.skipIf(!mongoEnabled)('IA do Mexerica account check with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    const now = new Date()
    const base = (id: ObjectId) => ({
      _id: id,
      email: `${id.toHexString()}@example.test`,
      name: 'Test',
      username: id.toHexString(),
      avatarURL: '',
      language: 'en-US',
      createdAt: now,
      updatedAt: now,
    })

    await users().insertMany([
      { ...base(signedUp), signupSource: { via: 'email' } },
      { ...base(google), googleID: `g-${google.toHexString()}` },
      base(bootstrapped),
      { ...base(deleted), signupSource: { via: 'email' }, deletedAt: now },
    ])
  })

  afterAll(async () => {
    await users().deleteMany({ _id: { $in: ids } })
    await grants().deleteMany({ _id: { $in: ids.map((id) => id.toHexString()) } })
    await closeDb()
  })

  test('takes an account that proved its email when it signed up', async () => {
    expect(await emailVerified(signedUp.toHexString())).toBe(true)
    expect(await emailVerified(google.toHexString())).toBe(true)
  })

  test('refuses an account made without proof, a disabled one, or an unknown id', async () => {
    expect(await emailVerified(bootstrapped.toHexString())).toBe(false)
    expect(await emailVerified(deleted.toHexString())).toBe(false)
    expect(await emailVerified(new ObjectId().toHexString())).toBe(false)
    expect(await emailVerified('not-an-id')).toBe(false)
  })

  test('allows nobody by default: only the server list or a right that has not ended', async () => {
    const id = signedUp.toHexString()
    const past = new Date(Date.now() - 60_000)

    expect(await mexericaAiAllowed([])(id)).toBe(false)
    expect(await mexericaAiAllowed([id])(id)).toBe(true)
    expect(await mexericaAiAllowed([bootstrapped.toHexString()])(bootstrapped.toHexString())).toBe(
      false,
    )
    await grants().insertOne({ _id: id, source: 'test', grantedAt: past, until: past })
    expect(await hasMexericaAiAccess(id)).toBe(false)
    expect(await mexericaAiAllowed([])(id)).toBe(false)
    await grants().updateOne({ _id: id }, { $unset: { until: '' } })
    expect(await mexericaAiAllowed([])(id)).toBe(true)
  })
})
