import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { findActiveOperator, gestaoOperators, grantOperator, revokeOperator } from './operators'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const tag = randomBytes(5).toString('hex')
const issuer = `https://${tag}.example.test`
const NOW = new Date('2099-03-20T12:00:00Z')
const later = (days: number) => new Date(NOW.getTime() + days * 86_400_000)
const owner = { issuer, subject: `owner-${tag}` }

describe.skipIf(!mongoEnabled)('management area operators', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await gestaoOperators().deleteMany({ issuer })
    await closeDb()
  })

  test('a grant is found by issuer and subject until it ends', async () => {
    const granted = await grantOperator({
      identity: owner,
      role: 'owner',
      grantedBy: 'bootstrap',
      expiresAt: later(90),
      now: NOW,
    })

    expect(await findActiveOperator(owner, NOW)).toEqual(granted)
    expect(await findActiveOperator(owner, later(91))).toBeNull()
  })

  test('the same subject from another issuer is someone else', async () => {
    expect(
      await findActiveOperator(
        { issuer: 'https://other.example.test', subject: owner.subject },
        NOW,
      ),
    ).toBeNull()
  })

  test('a revocation holds on the very next lookup, and a new grant replaces it', async () => {
    expect(await revokeOperator(owner, NOW)).toBe(true)
    expect(await findActiveOperator(owner, NOW)).toBeNull()
    expect(await revokeOperator(owner, NOW)).toBe(false)
    const again = await grantOperator({
      identity: owner,
      role: 'viewer',
      grantedBy: 'op-1',
      expiresAt: later(30),
      now: NOW,
    })

    expect(await findActiveOperator(owner, NOW)).toEqual(again)
    expect(await gestaoOperators().countDocuments({ issuer })).toBe(1)
  })

  test('a grant that already ended is refused', async () => {
    await expect(
      grantOperator({ identity: owner, role: 'owner', grantedBy: 'x', expiresAt: NOW, now: NOW }),
    ).rejects.toThrow(RangeError)
  })

  test('a row with a role this server does not know grants nothing', async () => {
    const odd = { issuer, subject: `odd-${tag}` }

    await gestaoOperators().insertOne({
      ...odd,
      role: 'superuser' as never,
      grantedAt: NOW,
      grantedBy: 'x',
      expiresAt: later(1),
    } as never)
    expect(await findActiveOperator(odd, NOW)).toBeNull()
  })
})
