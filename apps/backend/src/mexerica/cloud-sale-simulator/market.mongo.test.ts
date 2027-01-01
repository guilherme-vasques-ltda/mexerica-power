import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'

import { closeDb, connectDb } from '@/lib/db'

import { simulatorMarkets, setSimulatorBillingCountry } from './market'
import { simulatorOfferContext } from './wiring'

const enabled = Boolean(process.env.TEST_MONGODB_URI)

describe.skipIf(!enabled)('simulator team billing market', () => {
  const teamId = `simulator-market-${randomUUID()}`

  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await simulatorMarkets().deleteOne({ _id: teamId })
    await closeDb()
  })

  test('no market means no offer; the test page record supplies the market', async () => {
    expect(await simulatorOfferContext(teamId)).toBeNull()

    await setSimulatorBillingCountry(teamId, 'PT')

    expect(await simulatorOfferContext(teamId)).toMatchObject({
      market: { billingCountry: 'PT', lockedCurrency: null },
      offer: { planId: 'test_sim_cloud_month' },
    })
  })
})
