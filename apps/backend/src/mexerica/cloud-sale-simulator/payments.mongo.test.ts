import { createHash } from 'node:crypto'
import { afterAll, beforeEach, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { cloudCheckouts } from '../cloud-checkout/store'
import { STOCK_OFFER } from '../cloud-stock/store'

import { simulatorPayments } from './payments'

import type { CheckoutRecord, SimulatedInvoice } from '../cloud-checkout/store'
import type { StockQuote } from '../cloud-stock/commerce'

const at = (day: number) => new Date(`2099-06-${String(day).padStart(2, '0')}T12:00:00Z`)

describe.skipIf(!process.env.TEST_MONGODB_URI)('simulated provider payments', () => {
  const purchaseId = `purchase-${crypto.randomUUID()}`
  const teamId = 'team-for-simulator-payments'
  const quote: StockQuote = {
    offerId: STOCK_OFFER.id,
    version: 2,
    billingCountry: 'BR',
    currency: 'brl',
    amountMinor: 13,
    interval: 'month',
    planId: 'fixture-plan',
    priceId: 'fixture-price',
  }
  const invoice = (id: string, day: number, settlement: 'paid' | 'failed'): SimulatedInvoice => {
    const cycle = {
      subscriptionId: `subscription-${purchaseId}`,
      invoiceId: id,
      periodStart: at(day),
      periodEnd: at(day + 1),
    }

    return {
      cycle,
      payment: settlement === 'failed' ? 'none' : 'paid',
      stripe: {
        ...cycle,
        orderId: purchaseId,
        customerId: `customer-${purchaseId}`,
        quote,
        amountPaidMinor: settlement === 'paid' ? quote.amountMinor : 0,
        paidAt: settlement === 'paid' ? at(day) : null,
        settlement,
        subscriptionActive: true,
      },
      autumn: null,
      createdAt: at(day),
    }
  }

  beforeEach(async () => {
    await connectDb()
    await cloudCheckouts().deleteMany({ _id: purchaseId })
    const record: CheckoutRecord = {
      _id: purchaseId,
      teamId,
      attemptKey: purchaseId,
      machineId: 'machine-for-simulator-payments',
      generation: 1,
      quote,
      phase: 'linked',
      checkedAt: at(1),
      createdAt: at(1),
      simulated: {
        session: {
          checkoutId: `checkout-${purchaseId}`,
          url: 'https://checkout.example.test/session',
          stripeCustomerId: `customer-${purchaseId}`,
          openedAt: at(1),
          expiresAt: at(2),
        },
        state: 'complete',
        invoices: [invoice('invoice-old', 2, 'failed'), invoice('invoice-new', 3, 'paid')],
        attachKeys: [],
        refundKeys: [],
        refundStatus: 'pending',
      },
    }

    await cloudCheckouts().insertOne(record)
  })

  afterAll(async () => {
    await cloudCheckouts().deleteMany({ _id: purchaseId })
    await closeDb()
  })

  test('reads payment details from simulator invoices and paginates without card data', async () => {
    const first = await simulatorPayments(purchaseId)

    expect(first.payments).toHaveLength(2)
    expect(first.payments[0]).toMatchObject({
      date: at(3),
      amountMinor: quote.amountMinor,
      currency: quote.currency,
      methodKind: 'simulated',
      status: 'refund_pending',
    })
    expect(first.payments[0]).not.toHaveProperty('lastFour')
    expect(first.nextCursor).toBeNull()

    const cursor = Buffer.from(
      JSON.stringify({
        date: at(3).toISOString(),
        id: createHash('sha256').update('invoice-new').digest('hex'),
      }),
    ).toString('base64url')
    const next = await simulatorPayments(purchaseId, cursor)

    expect(next.payments).toHaveLength(1)
    expect(next.payments[0]).toMatchObject({ date: at(2), status: 'failed' })
  })

  test('returns a next cursor when payment history spans multiple pages', async () => {
    await cloudCheckouts().updateOne(
      { _id: purchaseId },
      {
        $set: {
          'simulated.invoices': Array.from({ length: 22 }, (_, index) =>
            invoice(`invoice-${index + 1}`, index + 1, 'paid'),
          ),
        },
      },
    )
    const first = await simulatorPayments(purchaseId)
    const second = await simulatorPayments(purchaseId, first.nextCursor ?? undefined)

    expect(first.payments).toHaveLength(20)
    expect(first.nextCursor).not.toBeNull()
    expect(Buffer.from(first.nextCursor!, 'base64url').toString()).not.toContain('invoice-')
    expect(second.payments).toHaveLength(2)
    expect(second.nextCursor).toBeNull()
    expect(first.payments[0]?.date).toEqual(at(22))
    expect(second.payments[0]?.date).toEqual(at(2))
  })
})
