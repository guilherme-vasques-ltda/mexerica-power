import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, withTransaction } from '@/lib/db'

import { CLOUD_HISTORY, appendCloudHistory, cloudHistory, ensureCloudHistoryIndexes } from './store'
import { MEXERICA_TEAM_DATA } from '../team-data/registry'

const now = new Date('2099-06-01T12:00:00Z')

describe.skipIf(!process.env.TEST_MONGODB_URI)('cloud purchase history', () => {
  const team = new ObjectId().toHexString()
  const customerId = new ObjectId().toHexString()
  const purchase = `purchase-${team}`
  const registryEntry = MEXERICA_TEAM_DATA.find((entry) => entry.collection === CLOUD_HISTORY)!

  beforeEach(async () => {
    await connectDb()
    await ensureCloudHistoryIndexes()
    await cloudHistory().deleteMany({ team })
  })

  afterAll(async () => {
    await cloudHistory().deleteMany({ team })
    await closeDb()
  })

  test('a delivered event is recorded once when delivered twice', async () => {
    const event = {
      purchase,
      team,
      customerId,
      kind: 'paid' as const,
      time: now,
      actor: 'provider' as const,
      idempotencyKey: 'provider-event-1',
      paymentQuote: { revision: 'test-revision', currency: 'brl', amountMinor: 11 },
    }

    await withTransaction(async (session) => {
      await appendCloudHistory(event, session)
      await appendCloudHistory(event, session)
    })

    expect(
      await cloudHistory().countDocuments({ purchase, idempotencyKey: event.idempotencyKey }),
    ).toBe(1)
  })

  test('account erasure removes its id without deleting history; team erasure removes entries', async () => {
    await withTransaction((session) =>
      appendCloudHistory(
        {
          purchase,
          team,
          customerId,
          kind: 'reserved',
          time: now,
          actor: 'customer',
          idempotencyKey: 'reserve-attempt-1',
        },
        session,
      ),
    )

    await registryEntry.eraseAccount?.(customerId)
    expect(await cloudHistory().findOne({ purchase })).toMatchObject({ purchase, team })
    expect(await cloudHistory().findOne({ purchase })).not.toHaveProperty('customerId')

    await registryEntry.eraseTeam?.(team)
    expect(await cloudHistory().countDocuments({ team })).toBe(0)
  })
})
