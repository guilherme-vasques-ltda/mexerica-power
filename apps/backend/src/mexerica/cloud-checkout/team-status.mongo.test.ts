import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

import { STOCK_OFFER, stockMachines, stockOrders } from '../cloud-stock/store'

import { reserveForCheckout } from './reserve'
import { sendCheckout } from './send'
import { cloudCheckouts } from './store'

import type { SalePorts } from './ports'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)

describe.skipIf(!mongoEnabled)('checkout submission and team deletion', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await closeDb()
  })

  for (const disappears of ['before_preview', 'during_preview', 'never'] as const) {
    test(`honors team deletion: ${disappears}`, async () => {
      const team = new ObjectId()
      const owner = new ObjectId()
      const now = new Date()
      const attemptKey = randomUUID()
      const machineId = randomUUID()
      const quote = {
        offerId: STOCK_OFFER.id,
        version: 1,
        billingCountry: 'BR',
        currency: 'brl',
        amountMinor: 3,
        interval: 'month' as const,
        planId: 'sample-plan',
        priceId: 'sample-local',
      }

      await teams().insertOne({
        _id: team,
        ownerID: owner,
        name: 'Fictitious',
        avatarUrl: '',
        contactEmails: [],
        members: [{ userId: owner, role: 'ADMINISTRATOR', joinedAt: now }],
        createdAt: now,
        updatedAt: now,
      })
      try {
        await stockMachines().insertOne({
          _id: machineId,
          provider: 'fixture',
          providerRef: machineId,
          region: STOCK_OFFER.region,
          generation: 1,
          verified: true,
          blocked: false,
          size: STOCK_OFFER,
          healthy: true,
          lastSignalAt: now,
          createdAt: now,
        })
        const order = await reserveForCheckout(
          {
            teamId: team.toHexString(),
            userId: owner.toHexString(),
            attemptKey,
            quote,
            expiresAt: new Date(now.getTime() + 10_000),
          },
          now,
        )
        const removeTeam = () => teams().updateOne({ _id: team }, { $set: { deletedAt: now } })
        let previews = 0
        let attaches = 0
        const ports: SalePorts = {
          environment: 'test',
          verify: { stripe: () => null, autumn: () => null },
          offer: () =>
            Promise.resolve({
              offerId: quote.offerId,
              version: quote.version,
              planId: quote.planId,
              local: { country: 'BR', currency: 'brl', priceId: quote.priceId, amountMinor: 3 },
              international: {
                countries: ['US'],
                currency: 'usd',
                priceId: 'sample-us',
                amountMinor: 2,
              },
              localMinorPerInternationalUnit: 200,
            }),
          preview: async () => {
            previews++
            if (disappears === 'during_preview') await removeTeam()

            return {
              orderId: order._id,
              teamId: order.teamId,
              generation: order.generation,
              expiryEnforced: true,
              market: { billingCountry: 'BR', lockedCurrency: null },
              quote,
            }
          },
          attach: () => {
            attaches++

            return Promise.resolve()
          },
          find: () => Promise.resolve('absent'),
          refund: async () => 'pending',
          notifyOperator: async () => undefined,
        }

        if (disappears === 'before_preview') await removeTeam()
        await sendCheckout(order._id, ports, now)
        expect(previews).toBe(disappears === 'before_preview' ? 0 : 1)
        expect(attaches).toBe(disappears === 'never' ? 1 : 0)
        expect(await cloudCheckouts().findOne({ _id: order._id })).toMatchObject({
          phase: disappears === 'never' ? 'sent' : 'pending',
        })
        expect((await stockMachines().findOne({ _id: machineId }))?.orderId).toBe(order._id)
      } finally {
        await cloudCheckouts().deleteMany({ attemptKey })
        await stockOrders().deleteMany({ attemptKey })
        await stockMachines().deleteOne({ _id: machineId })
        await teams().deleteOne({ _id: team })
      }
    })
  }
})
