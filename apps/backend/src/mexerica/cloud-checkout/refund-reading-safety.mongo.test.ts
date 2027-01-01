import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'

import { receiveSignal, registerMachine } from '../cloud-stock/machines'
import { reserveForCheckout } from './reserve'
import { advanceCheckout } from './reconcile'
import { cloudCheckouts } from './store'
import { STOCK_OFFER, stockMachines, stockOrders } from '../cloud-stock/store'

import type { StockQuote } from '../cloud-stock/commerce'
import type { ProviderCheckout, SalePorts } from './ports'

const enabled = Boolean(process.env.TEST_MONGODB_URI)
const now = new Date('2099-03-20T12:00:00Z')
const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000)
const quote: StockQuote = {
  offerId: STOCK_OFFER.id,
  version: 1,
  billingCountry: 'BR',
  currency: 'brl',
  amountMinor: 41,
  interval: 'month',
  planId: 'fixture-plan',
  priceId: 'fixture-price',
}

async function preparedMachine(provider: string) {
  const machineId = await registerMachine(
    { provider, providerRef: crypto.randomUUID(), region: STOCK_OFFER.region },
    now,
  )

  await stockMachines().updateOne({ _id: machineId }, { $set: { verified: true } })
  await receiveSignal(
    {
      machineId,
      generation: 1,
      healthy: true,
      size: {
        vcpus: STOCK_OFFER.vcpus,
        memoryGb: STOCK_OFFER.memoryGb,
        diskGb: STOCK_OFFER.diskGb,
      },
    },
    now,
  )

  return machineId
}

describe.skipIf(!enabled)(
  'refund decisions require a confirmed, permanently ended subscription',
  () => {
    const teamIds: ObjectId[] = []
    const orderIds: string[] = []
    const providerRefs: string[] = []

    beforeAll(async () => {
      await connectDb()
    })

    afterAll(async () => {
      await Promise.all([
        cloudCheckouts().deleteMany({ _id: { $in: orderIds } }),
        stockOrders().deleteMany({ teamId: { $in: teamIds.map((id) => id.toHexString()) } }),
        stockMachines().deleteMany({ provider: { $in: providerRefs } }),
        db()
          .collection('teams')
          .deleteMany({ _id: { $in: teamIds } }),
      ])
      await closeDb()
    })

    async function run(reading: 'late' | 'paused' | 'incomplete') {
      const teamIdObject = new ObjectId()
      const userId = new ObjectId()
      const teamId = teamIdObject.toHexString()
      const machineProvider = `fixture-${reading}-${teamId}`

      teamIds.push(teamIdObject)
      providerRefs.push(machineProvider)
      await db()
        .collection('teams')
        .insertOne({
          _id: teamIdObject,
          ownerID: userId,
          name: 'Fixture team',
          members: [{ userId, role: 'ADMINISTRATOR', joinedAt: now }],
          createdAt: now,
          updatedAt: now,
        })
      await preparedMachine(machineProvider)
      const order = await reserveForCheckout(
        {
          teamId,
          userId: userId.toHexString(),
          attemptKey: `attempt-${reading}`,
          quote,
          expiresAt: at(120),
        },
        now,
      )

      orderIds.push(order._id)
      const session = {
        checkoutId: `checkout-${order._id}`,
        url: `https://checkout.example.test/${order._id}`,
        stripeCustomerId: `customer-${teamId}`,
        openedAt: at(1),
        expiresAt: at(120),
      }

      await cloudCheckouts().updateOne({ _id: order._id }, { $set: { phase: 'open', session } })

      const cycle = {
        subscriptionId: `subscription-${order._id}`,
        invoiceId: `invoice-${order._id}`,
        periodStart: at(1),
        periodEnd: at(24 * 60),
      }
      const stripe =
        reading === 'incomplete'
          ? null
          : {
              ...cycle,
              orderId: order._id,
              customerId: session.stripeCustomerId,
              quote,
              amountPaidMinor: quote.amountMinor,
              paidAt: reading === 'late' ? at(121) : at(2),
              settlement: 'paid' as const,
              subscriptionActive: true,
            }
      const found: ProviderCheckout = {
        ...session,
        state: 'complete',
        payment: reading === 'incomplete' ? 'unknown' : 'paid',
        cycle: reading === 'incomplete' ? null : cycle,
        stripe,
        autumn:
          reading === 'paused'
            ? {
                subscriptionId: cycle.subscriptionId,
                customerId: teamId,
                planId: quote.planId,
                version: quote.version,
                periodStart: cycle.periodStart,
                periodEnd: cycle.periodEnd,
                granted: false,
              }
            : null,
      }
      let refundCalls = 0
      const ports: SalePorts = {
        environment: 'test',
        verify: { stripe: () => null, autumn: () => null },
        offer: async () => {
          throw new Error('unused')
        },
        preview: async () => {
          throw new Error('unused')
        },
        attach: async () => {
          throw new Error('unused')
        },
        find: async () => found,
        refund: async () => {
          refundCalls++

          return 'pending'
        },
        notifyOperator: async () => undefined,
      }

      await advanceCheckout(order._id, ports, reading === 'late' ? at(123) : at(63))

      return refundCalls
    }

    test('late payment, pause, and incomplete readings do not request refunds', async () => {
      expect(await run('late')).toBe(0)
      expect(await run('paused')).toBe(0)
      expect(await run('incomplete')).toBe(0)
    })
  },
)
