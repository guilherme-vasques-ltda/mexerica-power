import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'

import { closeDb, connectDb } from '@/lib/db'

import { advancePendingCheckouts } from './worker'
import { watchRetainedPayment } from './retained-payment'
import { cloudCheckouts, cloudOperatorNotices } from './store'

import type { SalePorts } from './ports'
import type { CheckoutRecord } from './store'

const enabled = Boolean(process.env.TEST_MONGODB_URI)
const openedAt = new Date('2098-01-01T00:00:00Z')
const expiresAt = new Date('2098-01-01T01:00:00Z')
const paidAt = new Date('2098-12-31T00:00:00Z')
const keepUntil = new Date('2099-01-01T00:00:00Z')
const afterKeep = new Date('2099-01-02T00:00:00Z')
const quote = {
  offerId: 'fixture-offer',
  version: 7,
  billingCountry: 'BR',
  currency: 'brl',
  amountMinor: 41,
  interval: 'month',
  planId: 'fixture-plan',
  priceId: 'fixture-price',
  units: 1,
} as const

function checkout(id: string, reclaiming = false): CheckoutRecord {
  const cycle = {
    subscriptionId: `subscription-${id}`,
    invoiceId: `invoice-applied-${id}`,
    periodStart: openedAt,
    periodEnd: keepUntil,
  }
  const allocation = {
    _id: id,
    teamId: `team-${id}`,
    userId: `user-${id}`,
    machineId: `machine-${id}`,
    generation: 1,
    quote,
    deviceId: `device-${id}`,
  }

  return {
    _id: id,
    teamId: allocation.teamId,
    attemptKey: `attempt-${id}`,
    machineId: allocation.machineId,
    generation: 1,
    quote,
    phase: 'linked',
    session: {
      checkoutId: `checkout-${id}`,
      url: `https://checkout.example.test/${id}`,
      stripeCustomerId: `customer-${id}`,
      openedAt,
      expiresAt,
    },
    renewal: {
      allocation,
      allocations: [allocation],
      binding: `binding-${id}`,
      revision: 1,
      checkedAt: afterKeep,
      pending: [],
      cycle,
      status: 'retained',
      graceUntil: keepUntil,
      keepUntil,
      review: false,
    },
    confirmedAt: openedAt,
    checkedAt: afterKeep,
    createdAt: openedAt,
    ...(reclaiming ? { reclaiming: { orderId: id, at: afterKeep } } : {}),
  }
}

function provider(record: CheckoutRecord) {
  const currentInvoiceId = `invoice-newest-${record._id}`

  return {
    ...record.session!,
    state: 'complete',
    payment: 'paid',
    cycle: {
      subscriptionId: record.renewal!.cycle.subscriptionId,
      invoiceId: currentInvoiceId,
      periodStart: paidAt,
      periodEnd: new Date(2099, 6, 1),
    },
    stripe: {
      subscriptionId: record.renewal!.cycle.subscriptionId,
      orderId: record._id,
      customerId: record.session!.stripeCustomerId,
      invoiceId: currentInvoiceId,
      quote: record.quote,
      amountPaidMinor: record.quote.amountMinor,
      paidAt,
      settlement: 'paid',
      subscriptionActive: true,
      periodStart: record.renewal!.cycle.periodStart,
      periodEnd: record.renewal!.cycle.periodEnd,
    },
    autumn: null,
  } as const
}

describe.skipIf(!enabled)('retained payment recovery', () => {
  const ids: string[] = []
  const notices: { kind: string; orderId: string | null }[] = []
  let ports: SalePorts

  beforeAll(async () => {
    await connectDb()
    ports = {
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
      find: async (id) => {
        const row = await cloudCheckouts().findOne({ _id: id })

        return row ? provider(row) : 'absent'
      },
      unappliedReviewWaitMs: 120_000,
      refund: async () => 'pending',
      notifyOperator: async (kind, orderId) => {
        notices.push({ kind, orderId })
      },
    }
  })

  afterAll(async () => {
    await cloudCheckouts().deleteMany({ _id: { $in: ids } })
    await cloudOperatorNotices().deleteMany({ orderId: { $in: ids } })
    await closeDb()
  })

  test('waits for an unapplied invoice, then marks and notifies once', async () => {
    const sale = checkout(randomUUID())

    ids.push(sale._id)
    await cloudCheckouts().insertOne(sale)
    await watchRetainedPayment(sale, ports, afterKeep, 'payment_after_keep_until')
    expect((await cloudCheckouts().findOne({ _id: sale._id }))?.paymentUnappliedAt).toEqual(
      afterKeep,
    )
    expect((await cloudCheckouts().findOne({ _id: sale._id }))?.paymentReview).toBeUndefined()

    await watchRetainedPayment(
      (await cloudCheckouts().findOne({ _id: sale._id }))!,
      ports,
      new Date(afterKeep.getTime() + 119_999),
      'payment_after_keep_until',
    )
    expect((await cloudCheckouts().findOne({ _id: sale._id }))?.paymentReview).toBeUndefined()

    const due = new Date(afterKeep.getTime() + 120_000)

    await watchRetainedPayment(
      (await cloudCheckouts().findOne({ _id: sale._id }))!,
      ports,
      due,
      'payment_after_keep_until',
    )
    await watchRetainedPayment(
      (await cloudCheckouts().findOne({ _id: sale._id }))!,
      ports,
      new Date(due.getTime() + 1),
      'payment_after_keep_until',
    )
    expect((await cloudCheckouts().findOne({ _id: sale._id }))?.paymentReview).toBe(
      'payment_after_keep_until',
    )
    expect(
      notices.filter((notice) => notice.kind === 'needs_person' && notice.orderId === sale._id),
    ).toHaveLength(1)
  })

  test('a reclaim marks an unapplied payment immediately', async () => {
    const sale = checkout(randomUUID(), true)

    ids.push(sale._id)
    await cloudCheckouts().insertOne(sale)
    await watchRetainedPayment(sale, ports, afterKeep, 'payment_after_keep_until')

    expect((await cloudCheckouts().findOne({ _id: sale._id }))?.paymentReview).toBe(
      'payment_after_reclaim',
    )
    expect(
      notices.filter((notice) => notice.kind === 'needs_person' && notice.orderId === sale._id),
    ).toHaveLength(1)
  })

  test('the worker reports an unapplied payment while the subscription is suspended', async () => {
    const sale = checkout(randomUUID())

    sale.renewal!.status = 'suspended'
    delete sale.renewal!.keepUntil
    ids.push(sale._id)
    await cloudCheckouts().insertOne(sale)
    await advancePendingCheckouts(ports, afterKeep)
    expect((await cloudCheckouts().findOne({ _id: sale._id }))?.paymentReview).toBeUndefined()
    await advancePendingCheckouts(ports, new Date(afterKeep.getTime() + 61 * 60_000))

    expect((await cloudCheckouts().findOne({ _id: sale._id }))?.paymentReview).toBe(
      'suspended_payment_unapplied',
    )
    expect(
      notices.filter((notice) => notice.kind === 'needs_person' && notice.orderId === sale._id),
    ).toHaveLength(1)
  })

  test('the Mongo pass resumes a reclaim interrupted after reclaiming was saved', async () => {
    const sale = checkout(randomUUID(), true)

    ids.push(sale._id)
    await cloudCheckouts().insertOne(sale)
    await advancePendingCheckouts(ports, afterKeep)
    await advancePendingCheckouts(ports, new Date(afterKeep.getTime() + 1))

    expect((await cloudCheckouts().findOne({ _id: sale._id }))?.paymentReview).toBe(
      'payment_after_reclaim',
    )
    expect(
      notices.filter((notice) => notice.kind === 'needs_person' && notice.orderId === sale._id),
    ).toHaveLength(1)
  })

  test('the Mongo pass retries the notice if the process stopped after saving review', async () => {
    const sale = { ...checkout(randomUUID()), paymentReview: 'payment_after_reclaim' }

    ids.push(sale._id)
    await cloudCheckouts().insertOne(sale)
    await advancePendingCheckouts(ports, afterKeep)

    expect(
      notices.filter((notice) => notice.kind === 'needs_person' && notice.orderId === sale._id),
    ).toHaveLength(1)
    await advancePendingCheckouts(ports, new Date(afterKeep.getTime() + 1))
    expect(
      notices.filter((notice) => notice.kind === 'needs_person' && notice.orderId === sale._id),
    ).toHaveLength(1)
  })
})
