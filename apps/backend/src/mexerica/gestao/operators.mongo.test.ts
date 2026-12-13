import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'

import {
  findActiveOperator,
  forgetOperator,
  gestaoOperators,
  grantOperator,
  revokeOperator,
} from './operators'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const NOW = new Date('2099-03-20T12:00:00Z')
const later = (days: number) => new Date(NOW.getTime() + days * 86_400_000)
const owner = new ObjectId().toHexString()
const other = new ObjectId().toHexString()
const made: string[] = [owner, other]

describe.skipIf(!mongoEnabled)('management area operators', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await gestaoOperators().deleteMany({ userId: { $in: made } })
    await closeDb()
  })

  test('a grant is found by the account until it ends', async () => {
    const granted = await grantOperator({
      userId: owner,
      role: 'owner',
      grantedBy: 'server',
      expiresAt: later(90),
      now: NOW,
    })

    expect(granted.userId).toBe(owner)
    expect(await findActiveOperator(owner, NOW)).toEqual(granted)
    expect(await findActiveOperator(owner, later(91))).toBeNull()
    expect(await findActiveOperator(other, NOW)).toBeNull()
  })

  test('a revocation holds on the very next lookup; a new grant keeps the old one in the history', async () => {
    expect(await revokeOperator(owner, NOW)).toBe(true)
    expect(await findActiveOperator(owner, NOW)).toBeNull()
    expect(await revokeOperator(owner, NOW)).toBe(false)
    const again = await grantOperator({
      userId: owner,
      role: 'viewer',
      grantedBy: 'server',
      expiresAt: later(30),
      now: NOW,
    })
    const row = await gestaoOperators().findOne({ userId: owner })

    expect(await findActiveOperator(owner, NOW)).toEqual(again)
    expect(await gestaoOperators().countDocuments({ userId: owner })).toBe(1)
    expect(row?.revokedAt).toBeUndefined()
    expect(row?.history).toEqual([
      { role: 'owner', grantedAt: NOW, grantedBy: 'server', expiresAt: later(90), revokedAt: NOW },
    ])
  })

  test('a grant that already ended is refused', async () => {
    await expect(
      grantOperator({ userId: owner, role: 'owner', grantedBy: 'x', expiresAt: NOW, now: NOW }),
    ).rejects.toThrow(RangeError)
  })

  test('a row without a real end date, or with a role this server does not know, grants nothing', async () => {
    const cases: [string, Record<string, unknown>][] = [
      ['missing', {}],
      ['text', { expiresAt: later(30).toISOString() }],
      ['number', { expiresAt: later(30).getTime() }],
      ['null', { expiresAt: null }],
      ['role', { expiresAt: later(30), role: 'superuser' }],
    ]

    for (const [, fields] of cases) {
      const userId = new ObjectId().toHexString()

      made.push(userId)
      await gestaoOperators().insertOne({
        userId,
        role: 'owner',
        grantedAt: NOW,
        grantedBy: 'x',
        ...fields,
      } as never)
      expect(await findActiveOperator(userId, NOW)).toBeNull()
    }
  })

  test('when the account is erased, its access goes with it', async () => {
    await forgetOperator(owner)

    expect(await gestaoOperators().findOne({ userId: owner })).toBeNull()
  })
})
