// The stock's private entry against a real database, with fictitious machines and teams.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'

import { receiveSignal } from '../cloud-stock/machines'
import { reserveMachine } from '../cloud-stock/orders'
import { stockMachines, stockOrders } from '../cloud-stock/store'

import { gestaoAudit } from './audit'
import { STALLED_RESERVATION_MS, stockOperations } from './stock'

import type { stockView } from './stock'
import type { Operation } from './operations'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const NOW = new Date('2099-03-20T12:00:00Z')
const later = (ms: number) => new Date(NOW.getTime() + ms)
const operator = { id: new ObjectId().toHexString(), userId: 'u', role: 'owner' as const }
const operations = stockOperations()
const teamId = new ObjectId()

const run = (key: string, body: Record<string, unknown>, now = NOW) =>
  operations[key]!.run({
    body,
    now,
    token: '',
    decision: { operator } as never,
    origin: 'https://panel.example.test',
    record: () => Promise.resolve(true),
  })

const read = async (now = NOW) =>
  (await run('GET /v1/stock', {}, now)).body as ReturnType<typeof stockView>

async function readyMachine() {
  const added = await run('POST /v1/stock/add', {
    provider: 'provider-a',
    providerRef: 'contract-001',
    region: 'eu',
  })
  const { id } = added.body as { id: string }

  await run('POST /v1/stock/change', { id, verified: true })
  await receiveSignal(
    { machineId: id, generation: 1, healthy: true, size: { vcpus: 4, memoryGb: 8, diskGb: 80 } },
    NOW,
  )

  return id
}

describe.skipIf(!mongoEnabled)('machine stock entry with its database', () => {
  beforeAll(async () => {
    await connectDb()
  })

  beforeEach(async () => {
    await Promise.all([stockMachines().deleteMany({}), stockOrders().deleteMany({})])
  })

  afterAll(async () => {
    await db().collection('teams').deleteOne({ _id: teamId })
    await gestaoAudit().deleteMany({ operatorId: operator.id })
    await closeDb()
  })

  test('empty, last vacancy, silent machine and blocked machine', async () => {
    expect(await read()).toMatchObject({ offer: { vacancies: 0 }, machines: [], orders: [] })
    const id = await readyMachine()

    expect(await read()).toMatchObject({ offer: { vacancies: 1 } })
    expect((await read()).machines[0]).toMatchObject({ id, state: 'available', signal: 'recent' })
    expect(await read(later(91_000))).toMatchObject({ offer: { vacancies: 0 } })
    expect((await read(later(91_000))).machines[0]).toMatchObject({ state: 'offline' })
    await run('POST /v1/stock/change', { id, blocked: true })
    expect(await read()).toMatchObject({ offer: { vacancies: 0 } })
    expect((await read()).machines[0]).toMatchObject({ state: 'blocked' })
  })

  test('a reservation takes the vacancy, then shows why it is stuck', async () => {
    await readyMachine()
    const userId = new ObjectId()

    await db()
      .collection('teams')
      .insertOne({ _id: teamId, members: [{ userId, role: 'ADMINISTRATOR' }] })
    await reserveMachine(
      {
        teamId: teamId.toHexString(),
        userId: userId.toHexString(),
        attemptKey: 'attempt-1',
        quote: {
          offerId: 'box-4x8-v1',
          version: 1,
          billingCountry: 'ZZ',
          currency: 'USD',
          amountMinor: 1,
          interval: 'month',
          planId: 'plan-test',
          priceId: 'price-test',
        },
      },
      NOW,
    )
    const fresh = await read()

    expect(fresh.offer.vacancies).toBe(0)
    expect(fresh.machines[0]).toMatchObject({ state: 'reserved' })
    expect(fresh.orders[0]).toMatchObject({ status: 'reserved', attention: null })
    expect(JSON.stringify(fresh)).not.toContain(teamId.toHexString())
    expect(JSON.stringify(fresh)).not.toContain(userId.toHexString())
    expect((await read(later(91_000))).orders[0]).toMatchObject({ attention: 'machine' })
    await receiveSignal(
      {
        machineId: fresh.machines[0]!.id,
        generation: 1,
        healthy: true,
        size: { vcpus: 4, memoryGb: 8, diskGb: 80 },
      },
      later(STALLED_RESERVATION_MS + 1000),
    )
    expect((await read(later(STALLED_RESERVATION_MS + 1000))).orders[0]).toMatchObject({
      attention: 'stalled',
    })
  })

  test('a machine that does not exist is refused', async () => {
    const result = await run('POST /v1/stock/change', {
      id: crypto.randomUUID(),
      blocked: true,
    })

    expect(result).toMatchObject({ status: 400, body: { error: { code: 'unknown_machine' } } })
  })
})
