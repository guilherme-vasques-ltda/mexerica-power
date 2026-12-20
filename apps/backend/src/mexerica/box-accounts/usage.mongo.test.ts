// What holds the account's limits in MongoDB: a reservation made on stale usage loses, and an
// account keeps counting its machines while they end, so it cannot be removed under them.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { cloudMachines } from '../box-drivers/machines'

import { machinesOnAccount } from './routes'
import { boxAccountsCollection, findBoxAccount, reserveBoxUsage } from './store'

import type { BoxAccount } from './store'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const teamId = `team-${randomUUID()}`
const now = new Date('2026-12-20T12:00:00.000Z')
const account: BoxAccount = {
  _id: `acc-${randomUUID()}`,
  teamId,
  provider: 'agent',
  label: 'Team',
  limits: { maxRunning: 2, sizes: [], autoStopHours: 8, createsPerDay: 5 },
  createdBy: 'u1',
  createdAt: now,
  updatedAt: now,
}
const usage = (rev: number) => ({ day: '2026-12-20', creates: rev, pending: [now], rev })

describe.skipIf(!mongoEnabled)('the account’s usage with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    await boxAccountsCollection().insertOne({
      ...account,
      secret: { v: 1, alg: 'A256GCM', keyId: 'k', iv: '', authTag: '', ciphertext: '' },
    })
  })

  afterAll(async () => {
    await boxAccountsCollection().deleteMany({ teamId })
    await cloudMachines().deleteMany({ teamId })
    await closeDb()
  })

  test('two reservations on the same read: only the first is kept', async () => {
    const results = await Promise.all([
      reserveBoxUsage(account, usage(1)),
      reserveBoxUsage(account, usage(1)),
    ])

    expect(results.filter(Boolean)).toHaveLength(1)
    const read = await findBoxAccount(teamId, account._id)

    expect(read?.usage?.rev).toBe(1)
    expect(await reserveBoxUsage(account, usage(2))).toBe(false)
    expect(await reserveBoxUsage(read!, usage(2))).toBe(true)
  })

  test('a machine still ending keeps its account in use', async () => {
    await cloudMachines().insertOne({
      _id: randomUUID(),
      teamId,
      provider: 'agent',
      machineId: 'm1',
      accountId: account._id,
      userId: 'u1',
      createdBy: 'u1',
      ephemeral: false,
      endingAt: now,
      createdAt: now,
    })

    expect(await machinesOnAccount(teamId, account._id)).toEqual(['m1'])
  })
})
