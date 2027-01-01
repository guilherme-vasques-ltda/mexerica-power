import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'

import { closeDb, connectDb } from '@/lib/db'

import { cloudCheckouts } from '../cloud-checkout/store'
import { STOCK_OFFER, stockMachines, stockOrders } from '../cloud-stock/store'

import { customerPurchaseView } from './purchase-read'

import type { CheckoutRecord } from '../cloud-checkout/store'
import type { StockOrder } from '../cloud-stock/store'

const enabled = Boolean(process.env.TEST_MONGODB_URI)
const now = new Date('2099-06-01T12:00:00Z')
const quote = {
  offerId: STOCK_OFFER.id,
  version: 1,
  billingCountry: 'BR',
  currency: 'brl',
  amountMinor: 11,
  interval: 'month' as const,
  planId: 'test-plan',
  priceId: 'test-price',
}

describe.skipIf(!enabled)('customer cloud purchase status', () => {
  const teamId = `team-${randomUUID()}`
  const userId = `user-${randomUUID()}`
  const otherUserId = `user-${randomUUID()}`
  const purchaseId = randomUUID()
  const machineId = randomUUID()
  const order: StockOrder = {
    _id: purchaseId,
    teamId,
    userId,
    quote,
    attemptKey: `attempt-${purchaseId}`,
    machineId,
    generation: 1,
    status: 'reserved',
    createdAt: now,
  }
  const sale: CheckoutRecord = {
    _id: purchaseId,
    teamId,
    attemptKey: order.attemptKey,
    machineId,
    generation: order.generation,
    quote,
    phase: 'open',
    session: {
      checkoutId: `checkout-${purchaseId}`,
      url: `https://payments.example.test/${purchaseId}`,
      stripeCustomerId: `customer-${teamId}`,
      openedAt: now,
      expiresAt: new Date(now.getTime() + 60_000),
    },
    checkedAt: now,
    createdAt: now,
  }

  const connected = async () => true

  beforeAll(async () => {
    await connectDb()
    await stockOrders().insertOne(order)
    await cloudCheckouts().insertOne(sale)
  })

  afterAll(async () => {
    await Promise.all([
      stockOrders().deleteMany({ _id: purchaseId }),
      stockMachines().deleteMany({ _id: machineId }),
      cloudCheckouts().deleteMany({ _id: purchaseId }),
    ])
    await closeDb()
  })

  test('only the administrator who reserved an unexpired checkout can reopen payment', async () => {
    expect(
      await customerPurchaseView({ teamId, userId, isAdministrator: true, now, connected }),
    ).toEqual({
      step: 'waiting_payment',
      paymentUrl: sale.session!.url,
    })
    expect(
      await customerPurchaseView({
        teamId,
        userId: otherUserId,
        isAdministrator: true,
        now,
        connected,
      }),
    ).toEqual({ step: 'waiting_payment' })
    expect(await customerPurchaseView({ teamId, userId, isAdministrator: false, now })).toEqual({
      step: 'waiting_payment',
    })
  })

  test('a purchase waiting for support never offers the payment page again', async () => {
    await cloudCheckouts().updateOne({ _id: purchaseId }, { $set: { review: 'plan_not_granted' } })
    expect(
      await customerPurchaseView({ teamId, userId, isAdministrator: true, now, connected }),
    ).toEqual({ step: 'needs_support' })
    await cloudCheckouts().updateOne({ _id: purchaseId }, { $unset: { review: '' } })
  })

  test('a linked order is preparing until its machine is reporting healthy', async () => {
    await stockOrders().updateOne(
      { _id: purchaseId },
      { $set: { status: 'linked', deviceId: `device-${purchaseId}` } },
    )
    await cloudCheckouts().updateOne({ _id: purchaseId }, { $set: { confirmedAt: now } })

    expect(
      await customerPurchaseView({ teamId, userId, isAdministrator: true, now, connected }),
    ).toEqual({
      step: 'preparing',
    })

    await stockMachines().insertOne({
      _id: machineId,
      provider: 'simulator',
      providerRef: `purchase-read-${purchaseId}`,
      region: STOCK_OFFER.region,
      generation: 1,
      verified: true,
      blocked: false,
      size: { vcpus: 4, memoryGb: 8, diskGb: 80 },
      healthy: true,
      lastSignalAt: now,
      orderId: purchaseId,
      createdAt: now,
    })

    expect(
      await customerPurchaseView({ teamId, userId, isAdministrator: true, now, connected }),
    ).toEqual({
      step: 'ready',
    })
  })
})
