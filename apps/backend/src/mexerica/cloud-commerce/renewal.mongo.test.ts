import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'

import { receiveSaleEvent } from '../cloud-checkout/events'
import { cloudCheckouts, cloudSaleEvents } from '../cloud-checkout/store'
import { STOCK_OFFER, stockMachines, stockOrders } from '../cloud-stock/store'

import { deliverRenewalAction } from './renewal-delivery'
import { advanceCloudRenewal, processRenewalEvent } from './renewal-events'

import type { SaleEvent, SalePorts } from '../cloud-checkout/ports'
import type { StockOrder } from '../cloud-stock/store'
import type { RenewalCommand } from './renewal-delivery'
import type { RenewalPorts } from './renewal-events'

const enabled = Boolean(process.env.TEST_MONGODB_URI)
const at = (time: number) => new Date(Date.UTC(2099, 1, 1, 0, 0, time))
const team = new ObjectId()
const order: StockOrder = {
  _id: randomUUID(),
  teamId: team.toHexString(),
  userId: new ObjectId().toHexString(),
  machineId: randomUUID(),
  deviceId: randomUUID(),
  generation: 1,
  status: 'linked',
  createdAt: at(-800),
  linkedAt: at(-700),
  attemptKey: randomUUID(),
  quote: {
    offerId: STOCK_OFFER.id,
    version: 1,
    priceId: 'sample',
    planId: 'example',
    interval: 'month',
    currency: 'xxx',
    amountMinor: 1,
    billingCountry: 'ZZ',
  },
}
const original = {
  subscriptionId: randomUUID(),
  invoiceId: randomUUID(),
  periodStart: at(-700),
  periodEnd: at(0),
}
const next = {
  subscriptionId: original.subscriptionId,
  invoiceId: randomUUID(),
  periodStart: at(0),
  periodEnd: at(800),
}
const customer = randomUUID()
const paid: RenewalPorts = {
  graceMs: 10_000,
  keepMs: 10_000,
  read: () =>
    Promise.resolve({
      cycle: next,
      stripe: {
        ...next,
        customerId: customer,
        orderId: order._id,
        quote: order.quote,
        paidAt: at(1),
        amountPaidMinor: 1,
        settlement: 'paid',
        subscriptionActive: true,
      },
      autumn: {
        ...next,
        customerId: order.teamId,
        granted: true,
        version: order.quote.version,
        planId: order.quote.planId,
      },
    }),
}
const waiting: RenewalPorts = { ...paid, read: () => Promise.resolve(null) }
const sale = () => cloudCheckouts().findOne({ _id: order._id })
const state = async () => (await sale())?.renewal

async function emit(eventId: string, receivedAt = at(1)) {
  const verify = (): SaleEvent => ({
    id: eventId,
    environment: 'test',
    invoiceId: next.invoiceId,
    subscriptionId: original.subscriptionId,
  })
  const unexpected = () => {
    throw new Error('No second checkout')
  }
  const ports: SalePorts = {
    environment: 'test',
    verify: { stripe: verify, autumn: verify },
    offer: unexpected,
    preview: unexpected,
    attach: unexpected,
    find: unexpected,
    refund: unexpected,
    notifyOperator: async () => undefined,
  }

  return receiveSaleEvent('stripe', 'fixture', 'fixture', ports, receivedAt)
}

async function clean() {
  await Promise.all([
    cloudSaleEvents().deleteMany({ orderIds: order._id }),
    stockOrders().deleteOne({ _id: order._id }),
    stockMachines().deleteOne({ _id: order.machineId }),
    cloudCheckouts().deleteOne({ _id: order._id }),
    db().collection('teams').deleteOne({ _id: team }),
  ])
}

describe.skipIf(!enabled)('durable renewal transitions', () => {
  beforeAll(async () => {
    await connectDb()
  })
  beforeEach(async () => {
    await clean()
    await db().collection('teams').insertOne({ _id: team })
    await stockOrders().insertOne({ ...order })
    await stockMachines().insertOne({
      _id: order.machineId,
      orderId: order._id,
      generation: order.generation,
      region: STOCK_OFFER.region,
      size: {
        vcpus: STOCK_OFFER.vcpus,
        memoryGb: STOCK_OFFER.memoryGb,
        diskGb: STOCK_OFFER.diskGb,
      },
      healthy: true,
      verified: true,
      blocked: false,
      lastSignalAt: at(0),
      provider: 'fixture',
      providerRef: order.machineId,
      createdAt: at(-900),
    })
    await cloudCheckouts().insertOne({
      _id: order._id,
      teamId: order.teamId,
      machineId: order.machineId,
      generation: order.generation,
      attemptKey: order.attemptKey,
      quote: order.quote,
      cycle: original,
      phase: 'linked',
      confirmedAt: at(-700),
      createdAt: order.createdAt,
      checkedAt: at(-700),
      session: {
        checkoutId: randomUUID(),
        url: 'https://checkout.invalid/test',
        stripeCustomerId: customer,
        openedAt: at(-790),
        expiresAt: at(-600),
      },
    })
  })
  afterAll(async () => {
    await clean()
    await closeDb()
  })

  test('the existing inbox wakes a linked subscription exactly once, even with concurrent consumers', async () => {
    const eventId = randomUUID()

    expect(await emit(eventId)).toEqual([order._id])
    expect(await processRenewalEvent('autumn', eventId, paid, at(2))).toEqual([])
    const consumed = await Promise.all(
      Array.from({ length: 8 }, () => processRenewalEvent('stripe', eventId, paid, at(2))),
    )

    expect(consumed.flat()).toEqual([order._id])
    expect(await emit(eventId)).toEqual([order._id])
    expect(await processRenewalEvent('stripe', eventId, paid, at(3))).toEqual([])
    expect(await sale()).toMatchObject({
      phase: 'linked',
      cycle: original,
      renewal: { cycle: next, revision: 1, pending: [] },
    })
    expect(await cloudSaleEvents().findOne({ eventId })).toMatchObject({
      renewedOrderIds: [order._id],
    })
    expect(await stockOrders().countDocuments({ _id: order._id })).toBe(1)
  })

  test('a failed read leaves the event available and a race cannot overwrite newer evidence', async () => {
    const eventId = randomUUID()

    await emit(eventId)
    const failed = { ...paid, read: () => Promise.reject(new Error('unavailable')) }

    await expect(processRenewalEvent('stripe', eventId, failed, at(12))).rejects.toThrow(
      'unavailable',
    )
    expect(await state()).toBeUndefined()
    const delayed: RenewalPorts = {
      ...waiting,
      read: async () => {
        expect(await advanceCloudRenewal(order._id, paid, at(13))).toBe(true)

        return null
      },
    }

    expect(await processRenewalEvent('stripe', eventId, delayed, at(12))).toEqual([])
    expect(await processRenewalEvent('stripe', eventId, paid, at(14))).toEqual([order._id])
    expect(await state()).toMatchObject({ status: 'active', cycle: next, pending: [] })
  })

  test('a late payment supersedes pending suspension and retries reuse the same command id', async () => {
    const calls: RenewalCommand[] = []
    const collect = (command: RenewalCommand) => {
      calls.push(command)

      return Promise.resolve()
    }

    await advanceCloudRenewal(order._id, waiting, at(0))
    expect((await state())?.pending.map((a) => a.kind)).toEqual(['notify_due'])
    await advanceCloudRenewal(order._id, waiting, at(10))
    await advanceCloudRenewal(order._id, waiting, at(11))
    expect((await state())?.pending.map((a) => a.kind)).toEqual(['suspend'])
    await advanceCloudRenewal(order._id, paid, at(12))
    expect((await state())?.pending.map((a) => a.kind)).toEqual(['resume'])
    await expect(
      deliverRenewalAction(
        order._id,
        async (command) => {
          await collect(command)
          throw new Error('lost acknowledgement')
        },
        at(12),
        1000,
      ),
    ).rejects.toThrow('lost acknowledgement')
    expect(await deliverRenewalAction(order._id, collect, at(12), 1000)).toBe(false)
    const delivered = await Promise.all(
      Array.from({ length: 8 }, () => deliverRenewalAction(order._id, collect, at(13), 1000)),
    )

    expect(delivered.filter(Boolean)).toHaveLength(1)
    expect(calls).toHaveLength(2)
    expect(calls[0]).toEqual(calls[1])
    expect(calls[0]).toMatchObject({ kind: 'resume', deviceId: order.deviceId, generation: 1 })
    expect(calls[0]).not.toHaveProperty('quote')
    expect((await state())?.pending).toEqual([])
  })

  test('timers run without an event; competing deadlines and replays cannot queue a second suspension', async () => {
    await Promise.all(
      Array.from({ length: 8 }, () => advanceCloudRenewal(order._id, waiting, at(11))),
    )
    const pending = (await state())?.pending

    expect(pending).toHaveLength(1)
    expect(pending?.[0]?.kind).toBe('suspend')
    const eventId = randomUUID()

    await emit(eventId, at(12))
    expect(await processRenewalEvent('stripe', eventId, waiting, at(12))).toEqual([order._id])
    expect((await state())?.pending).toEqual(pending)
    expect(await advanceCloudRenewal(order._id, paid, at(10))).toBe(false)
    expect((await state())?.pending).toEqual(pending)
  })

  test('unlinked checkouts, stale allocations and deleted teams do not deliver commands', async () => {
    const unexpected = () => {
      throw new Error('wrong recipient')
    }

    await cloudCheckouts().updateOne({ _id: order._id }, { $set: { phase: 'open' } })
    expect(await advanceCloudRenewal(order._id, paid, at(1))).toBe(false)
    await cloudCheckouts().updateOne({ _id: order._id }, { $set: { phase: 'linked' } })
    await advanceCloudRenewal(order._id, waiting, at(11))
    await stockOrders().updateOne({ _id: order._id }, { $set: { userId: 'different' } })
    expect(await advanceCloudRenewal(order._id, paid, at(12))).toBe(false)
    expect(await deliverRenewalAction(order._id, unexpected, at(12), 1000)).toBe(false)
    await stockOrders().updateOne({ _id: order._id }, { $set: { userId: order.userId } })
    await db()
      .collection('teams')
      .updateOne({ _id: team }, { $set: { deletedAt: at(13) } })
    expect(await advanceCloudRenewal(order._id, paid, at(14))).toBe(false)
    expect(await deliverRenewalAction(order._id, unexpected, at(14), 1000)).toBe(false)
    expect((await state())?.status).toBe('suspended')
  })

  test('resuming requires a healthy machine on the same installation', async () => {
    const unexpected = () => {
      throw new Error('not ready')
    }

    await advanceCloudRenewal(order._id, waiting, at(11))
    await advanceCloudRenewal(order._id, paid, at(12))
    await stockMachines().updateOne({ _id: order.machineId }, { $set: { healthy: false } })
    expect(await deliverRenewalAction(order._id, unexpected, at(13), 1000)).toBe(false)
    await stockMachines().updateOne(
      { _id: order.machineId },
      { $inc: { generation: 1 }, $set: { healthy: true } },
    )
    expect(await deliverRenewalAction(order._id, unexpected, at(14), 1000)).toBe(false)
    expect((await state())?.pending[0]?.kind).toBe('resume')
  })

  test('an expired delivery cannot acknowledge a newer lease or race a billing transition', async () => {
    await advanceCloudRenewal(order._id, waiting, at(10))
    const eventId = randomUUID()

    await emit(eventId, at(11))
    const older = await deliverRenewalAction(
      order._id,
      async (first) => {
        expect(await processRenewalEvent('stripe', eventId, paid, at(11))).toEqual([])
        const newer = await deliverRenewalAction(
          order._id,
          (second) => {
            expect(second).toEqual(first)

            return Promise.resolve()
          },
          at(12),
          1000,
        )

        expect(newer).toBe(true)
      },
      at(11),
      1000,
    )

    expect(older).toBe(false)
    expect(await processRenewalEvent('stripe', eventId, paid, at(13))).toEqual([order._id])
    expect((await state())?.pending.map((a) => a.kind)).toEqual(['resume'])
  })

  test('a stale grace notice never blocks the overdue suspension', async () => {
    await advanceCloudRenewal(order._id, waiting, at(1))
    const unexpected = () => {
      throw new Error('stale notice')
    }

    expect(await deliverRenewalAction(order._id, unexpected, at(10), 1000)).toBe(false)
    expect(await advanceCloudRenewal(order._id, waiting, at(10))).toBe(true)
    expect((await state())?.pending.map((a) => a.kind)).toEqual(['suspend'])
  })

  test('a refund is held for review without releasing the linked machine', async () => {
    const review: RenewalPorts = {
      ...paid,
      read: async (request) => {
        const nextInvoice = await paid.read(request)

        if (!nextInvoice?.stripe) throw new Error('Missing invoice fixture')

        return { ...nextInvoice, stripe: { ...nextInvoice.stripe, settlement: 'refunded' } }
      },
    }

    await advanceCloudRenewal(order._id, review, at(12))
    await advanceCloudRenewal(order._id, paid, at(14))
    expect((await state())?.pending.map((a) => a.kind)).toEqual(['review', 'suspend'])
    expect((await state())?.review).toBe(true)
    expect((await stockMachines().findOne({ _id: order.machineId }))?.orderId).toBe(order._id)
  })
})
