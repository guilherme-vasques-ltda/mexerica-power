import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { forgetGestaoTarget, gestaoAudit, recordGestaoEntry } from './audit'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const tag = randomBytes(5).toString('hex')
const at = new Date('2099-03-20T12:00:00Z')

describe.skipIf(!mongoEnabled)('management area access record', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await gestaoAudit().deleteMany({ correlationId: new RegExp(`^${tag}`) })
    await closeDb()
  })

  test('an entry is durable once recorded, and expires on its own', async () => {
    await recordGestaoEntry({
      at,
      correlationId: `${tag}-1`,
      operatorId: 'op-1',
      role: 'owner',
      action: 'accounts.read',
      target: { kind: 'account', id: `acc-${tag}` },
      outcome: 'allowed',
    })

    expect(await gestaoAudit().findOne({ correlationId: `${tag}-1` })).toMatchObject({
      action: 'accounts.read',
      target: { kind: 'account', id: `acc-${tag}` },
    })
    const ttl = (await gestaoAudit().indexes()).find((index) => index.key.at === 1)

    expect(ttl?.expireAfterSeconds).toBe(395 * 86_400)
  })

  test('an erased account keeps the access record but loses the link to it', async () => {
    await recordGestaoEntry({
      at,
      correlationId: `${tag}-2`,
      operatorId: 'op-1',
      role: 'owner',
      action: 'teams.read',
      target: { kind: 'team', id: `acc-${tag}` },
      outcome: 'allowed',
    })
    await forgetGestaoTarget('account', `acc-${tag}`)

    expect(await gestaoAudit().findOne({ correlationId: `${tag}-1` })).toMatchObject({
      targetErased: true,
    })
    expect((await gestaoAudit().findOne({ correlationId: `${tag}-1` }))?.target).toBeUndefined()
    expect(await gestaoAudit().findOne({ correlationId: `${tag}-2` })).toMatchObject({
      target: { kind: 'team' },
    })
  })
})
