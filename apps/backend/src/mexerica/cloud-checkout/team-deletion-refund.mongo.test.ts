import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'
import { deleteTeam } from '@/lib/identity/team-removal'
import { deleteTeamForAdmin } from '@/lib/identity/directory-admin'
import { listTeamBoxes } from '@/lib/agent/devices/store'

import { receiveSignal, registerMachine } from '../cloud-stock/machines'
import { linkPaidOrder, reserveMachine } from '../cloud-stock/orders'
import { ensureStockIndexes, stockMachines, stockOrders } from '../cloud-stock/store'
import {
  cloudCheckouts,
  cloudOperatorNotices,
  cloudRefundRequests,
  cloudSubscriptionEndings,
  ensureCheckoutIndexes,
} from './store'
import { advancePendingCheckouts } from './worker'
import { prepareTeamDeletion } from './team-deletion'
import { processRefundRequest } from './refund'
import { createCloudSaleSimulator } from '../cloud-sale-simulator/ports'
import { CLOUD_STOCK_TEAM_DATA } from '../team-data/cloud-stock-data'

import type { SalePorts } from './ports'

const enabled = Boolean(process.env.TEST_MONGODB_URI)
const NOW = new Date()
const SIZE = { vcpus: 4, memoryGb: 8, diskGb: 80 }
const QUOTE = {
  offerId: 'box-4x8-v1',
  version: 1,
  billingCountry: 'ZZ',
  currency: 'xxx',
  amountMinor: 1,
  interval: 'month' as const,
  planId: 'plan-test',
  priceId: 'price-test',
}
const teamIds: ObjectId[] = []
const machineIds: string[] = []
const orderIds: string[] = []

async function clean() {
  await Promise.all([
    cloudRefundRequests().deleteMany({ _id: { $in: orderIds } }),
    cloudSubscriptionEndings().deleteMany({ _id: { $in: orderIds } }),
    cloudOperatorNotices().deleteMany({ orderId: { $in: orderIds } }),
    cloudCheckouts().deleteMany({ _id: { $in: orderIds } }),
    stockOrders().deleteMany({ _id: { $in: orderIds } }),
    stockMachines().deleteMany({ _id: { $in: machineIds } }),
    db()
      .collection('teams')
      .deleteMany({ _id: { $in: teamIds } }),
  ])
  teamIds.length = 0
  machineIds.length = 0
  orderIds.length = 0
}

async function makeTeam() {
  const _id = new ObjectId()
  const ownerId = new ObjectId()

  teamIds.push(_id)
  await db()
    .collection('teams')
    .insertOne({
      _id,
      name: 'Fictitious team',
      ownerID: ownerId,
      members: [{ userId: ownerId, role: 'ADMINISTRATOR', joinedAt: NOW }],
      createdAt: NOW,
      updatedAt: NOW,
    })

  return { teamId: _id.toHexString(), ownerId: ownerId.toHexString() }
}

async function makeOrder(
  buyer: { teamId: string; ownerId: string },
  options: { paid: boolean; delivered: boolean },
) {
  const machineId = await registerMachine(
    { provider: 'provider-a', providerRef: `contract-${machineIds.length + 100}`, region: 'eu' },
    NOW,
  )

  machineIds.push(machineId)
  await stockMachines().updateOne({ _id: machineId }, { $set: { verified: true } })
  await receiveSignal({ machineId, generation: 1, healthy: true, size: SIZE }, NOW)
  const attemptKey = `attempt-${orderIds.length + 1}`
  const order = await reserveMachine(
    { ...buyer, userId: buyer.ownerId, attemptKey, quote: QUOTE },
    NOW,
  )

  orderIds.push(order._id)
  if (options.delivered)
    await linkPaidOrder(
      order._id,
      async () => ({
        paid: true,
        granted: true,
        quote: QUOTE,
        periodStart: new Date(NOW.getTime() - 1_000),
        periodEnd: new Date(NOW.getTime() + 30 * 86_400_000),
      }),
      NOW,
    )
  await cloudCheckouts().insertOne({
    _id: order._id,
    teamId: buyer.teamId,
    attemptKey,
    machineId: order.machineId,
    generation: order.generation,
    quote: order.quote,
    units: [
      { orderId: order._id, unit: 1, machineId: order.machineId, generation: order.generation },
    ],
    phase: options.delivered ? 'linked' : 'open',
    ...(options.paid ? { confirmedAt: NOW, paymentConfirmedAt: NOW } : {}),
    checkedAt: NOW,
    createdAt: NOW,
  })

  return order
}

function workerPorts(): SalePorts {
  const unused = async () => {
    throw new Error('unused sale provider')
  }

  return {
    environment: 'test',
    verify: { stripe: () => null, autumn: () => null },
    offer: unused,
    preview: unused,
    attach: unused,
    find: async () => 'absent',
    refund: async () => 'pending',
    notifyOperator: async () => undefined,
  }
}

describe.skipIf(!enabled)('refund requests before team deletion', () => {
  beforeAll(async () => {
    await connectDb()
    await Promise.all([ensureStockIndexes(), ensureCheckoutIndexes()])
  })

  beforeEach(clean)

  afterAll(async () => {
    await clean()
    await closeDb()
  })

  test('a paid, undelivered purchase is queued only after deletion', async () => {
    const buyer = await makeTeam()
    const order = await makeOrder(buyer, { paid: true, delivered: false })
    let refundBeforeDelete = true

    expect(
      await deleteTeam(buyer.teamId, buyer.ownerId, undefined, async (teamId) => {
        await prepareTeamDeletion(teamId, async () => undefined)
        refundBeforeDelete = Boolean(await cloudRefundRequests().findOne({ _id: order._id }))
      }),
    ).toBe('deleted')

    expect(refundBeforeDelete).toBe(false)
    const request = await cloudRefundRequests().findOne({ _id: order._id })
    const deleted = await db()
      .collection('teams')
      .findOne({ _id: new ObjectId(buyer.teamId) })

    expect(request).toMatchObject({ _id: order._id })
    expect(request?.requestedAt).toBeInstanceOf(Date)
    expect(request).not.toHaveProperty('teamId')
    expect(request!.requestedAt.getTime()).toBeGreaterThanOrEqual(deleted!.deletedAt!.getTime())
    expect(await stockOrders().findOne({ _id: order._id })).toMatchObject({
      status: 'reserved',
      refundRequested: true,
    })
  })

  test('failure before deletion leaves the paid purchase and team untouched', async () => {
    const buyer = await makeTeam()
    const order = await makeOrder(buyer, { paid: true, delivered: false })

    await expect(
      deleteTeam(buyer.teamId, buyer.ownerId, undefined, (teamId) =>
        prepareTeamDeletion(teamId, async () => {
          throw new Error('turn cleanup unavailable')
        }),
      ),
    ).rejects.toThrow('turn cleanup unavailable')
    expect(
      (
        await db()
          .collection('teams')
          .findOne({ _id: new ObjectId(buyer.teamId) })
      )?.deletedAt,
    ).toBeUndefined()
    expect(await cloudRefundRequests().findOne({ _id: order._id })).toBeNull()
  })

  test('admin deletion uses the same post-delete refund path', async () => {
    const buyer = await makeTeam()
    const order = await makeOrder(buyer, { paid: true, delivered: false })

    expect(await deleteTeamForAdmin(buyer.teamId)).toBe('deleted')
    expect(await cloudRefundRequests().findOne({ _id: order._id })).toMatchObject({
      _id: order._id,
    })
  })

  test('the sale pass recovers a crash immediately after team deletion', async () => {
    const buyer = await makeTeam()
    const order = await makeOrder(buyer, { paid: true, delivered: false })

    await db()
      .collection('teams')
      .updateOne({ _id: new ObjectId(buyer.teamId) }, { $set: { deletedAt: NOW } })
    await advancePendingCheckouts(workerPorts(), NOW)

    expect(await cloudRefundRequests().findOne({ _id: order._id })).toMatchObject({
      _id: order._id,
    })
    expect(await stockOrders().findOne({ _id: order._id })).toMatchObject({
      status: 'reserved',
      refundRequested: true,
    })
  })

  test('an already queued refund can finish after team erasure using the configured provider', async () => {
    const buyer = await makeTeam()
    const order = await makeOrder(buyer, { paid: true, delivered: false })
    const sale = (await cloudCheckouts().findOne({ _id: order._id }))!
    const session = {
      checkoutId: 'fixture-checkout',
      url: 'https://fixture.invalid/checkout',
      stripeCustomerId: 'fixture-buyer',
      openedAt: NOW,
      expiresAt: new Date(NOW.getTime() + 60000),
    }
    const cycle = {
      subscriptionId: 'fixture-sub',
      invoiceId: 'fixture-invoice',
      periodStart: NOW,
      periodEnd: new Date(NOW.getTime() + 86400000),
    }

    await cloudCheckouts().updateOne(
      { _id: order._id },
      {
        $set: {
          session,
          cycle,
          simulated: {
            session,
            state: 'complete',
            attachKeys: [],
            refundKeys: [],
            invoices: [
              {
                cycle,
                payment: 'paid',
                createdAt: NOW,
                stripe: {
                  ...cycle,
                  orderId: order._id,
                  customerId: session.stripeCustomerId,
                  quote: sale.quote,
                  amountPaidMinor: sale.quote.amountMinor,
                  paidAt: NOW,
                  settlement: 'paid',
                  subscriptionActive: true,
                },
                autumn: {
                  ...cycle,
                  customerId: buyer.teamId,
                  planId: sale.quote.planId,
                  version: sale.quote.version,
                  granted: true,
                },
              },
            ],
          },
        },
      },
    )
    const { ports } = createCloudSaleSimulator({
      offerContext: async () => null,
      graceMs: 60000,
      keepMs: 300000,
      remindBeforeMs: [60000],
      sessionTtlMs: 900000,
      now: () => NOW,
    })

    expect(await ports.find(order._id)).toMatchObject({ payment: 'paid' })
    expect(await deleteTeam(buyer.teamId, buyer.ownerId)).toBe('deleted')
    expect(await cloudRefundRequests().findOne({ _id: order._id })).not.toBeNull()
    for (const entry of CLOUD_STOCK_TEAM_DATA) await entry.eraseTeam?.(buyer.teamId)
    expect(await cloudCheckouts().findOne({ _id: order._id })).toBeNull()
    expect(await processRefundRequest(order._id, ports, NOW)).toBe('refunded')
  })

  test('another refunded invoice cannot finish the queued invoice', async () => {
    const buyer = await makeTeam()
    const order = await makeOrder(buyer, { paid: true, delivered: false })
    const session = {
      checkoutId: 'same-checkout',
      url: 'https://fixture.invalid/checkout',
      stripeCustomerId: 'same-buyer',
      openedAt: NOW,
      expiresAt: new Date(NOW.getTime() + 60000),
    }
    const cycle = {
      subscriptionId: 'same-sub',
      invoiceId: 'invoice-A',
      periodStart: NOW,
      periodEnd: new Date(NOW.getTime() + 86400000),
    }

    await cloudCheckouts().updateOne({ _id: order._id }, { $set: { session, cycle } })
    expect(await deleteTeam(buyer.teamId, buyer.ownerId)).toBe('deleted')
    expect(await cloudRefundRequests().findOne({ _id: order._id })).toMatchObject({
      invoiceId: 'invoice-A',
    })
    const read = { ...cycle, invoiceId: 'invoice-B' }
    const ports: SalePorts = {
      ...workerPorts(),
      find: async () => ({
        ...session,
        state: 'complete',
        payment: 'paid',
        cycle: read,
        stripe: {
          ...read,
          orderId: order._id,
          customerId: session.stripeCustomerId,
          quote: QUOTE,
          amountPaidMinor: QUOTE.amountMinor,
          paidAt: NOW,
          settlement: 'refunded',
          subscriptionActive: false,
        },
        autumn: {
          ...read,
          customerId: buyer.teamId,
          planId: QUOTE.planId,
          version: QUOTE.version,
          granted: false,
        },
      }),
    }

    expect(await processRefundRequest(order._id, ports, NOW)).not.toBe('refunded')
    expect(await cloudRefundRequests().findOne({ _id: order._id })).not.toBeNull()
  })

  test('a newer invoice never takes the refund of the one that was paid first', async () => {
    const buyer = await makeTeam()
    const order = await makeOrder(buyer, { paid: true, delivered: false })
    const session = {
      checkoutId: 'two-invoices',
      url: 'https://fixture.invalid/checkout',
      stripeCustomerId: 'same-buyer',
      openedAt: NOW,
      expiresAt: new Date(NOW.getTime() + 60_000),
    }
    const cycle = {
      subscriptionId: 'same-sub',
      invoiceId: 'invoice-A',
      periodStart: NOW,
      periodEnd: new Date(NOW.getTime() + 86_400_000),
    }
    const asked: (string | undefined)[] = []
    let invoiceId = 'invoice-B'
    let settlement: 'paid' | 'refunded' = 'paid'
    const ports: SalePorts = {
      ...workerPorts(),
      find: async () => ({
        ...session,
        state: 'complete',
        payment: 'paid',
        cycle: { ...cycle, invoiceId },
        stripe: {
          ...cycle,
          invoiceId,
          orderId: order._id,
          customerId: session.stripeCustomerId,
          quote: QUOTE,
          amountPaidMinor: QUOTE.amountMinor,
          paidAt: NOW,
          settlement,
          subscriptionActive: settlement === 'paid',
        },
        autumn: {
          ...cycle,
          customerId: buyer.teamId,
          planId: QUOTE.planId,
          version: QUOTE.version,
          granted: settlement === 'paid',
        },
      }),
      refund: async (_orderId, _key, invoice) => {
        asked.push(invoice)
        settlement = 'refunded'

        return 'refunded'
      },
    }

    await cloudCheckouts().updateOne({ _id: order._id }, { $set: { session, cycle } })
    expect(await deleteTeam(buyer.teamId, buyer.ownerId)).toBe('deleted')
    expect(await processRefundRequest(order._id, ports, NOW)).toBe('requested')
    expect(asked).toEqual([])
    expect(await cloudRefundRequests().findOne({ _id: order._id })).toMatchObject({
      invoiceId: 'invoice-A',
      hold: 'refund_incomplete',
    })
    await cloudRefundRequests().updateOne({ _id: order._id }, { $unset: { hold: '' } })
    invoiceId = 'invoice-A'
    expect(await processRefundRequest(order._id, ports, NOW)).toBe('refunded')
    expect(asked).toEqual(['invoice-A'])
  })

  test('delivery and unpaid reservations never create a deletion refund', async () => {
    const deliveredTeam = await makeTeam()
    const delivered = await makeOrder(deliveredTeam, { paid: true, delivered: true })
    const boxes = await listTeamBoxes(deliveredTeam.teamId)

    expect(
      await deleteTeam(
        deliveredTeam.teamId,
        deliveredTeam.ownerId,
        boxes.map(({ userId, deviceId }) => ({ userId, deviceId })),
      ),
    ).toBe('deleted')
    expect(await cloudRefundRequests().findOne({ _id: delivered._id })).toBeNull()

    const unpaidTeam = await makeTeam()
    const unpaid = await makeOrder(unpaidTeam, { paid: false, delivered: false })
    let refundBeforeDelete = false

    expect(
      await deleteTeam(unpaidTeam.teamId, unpaidTeam.ownerId, undefined, async (teamId) => {
        await prepareTeamDeletion(teamId, async () => undefined)
        refundBeforeDelete = Boolean(await cloudRefundRequests().findOne({ _id: unpaid._id }))
      }),
    ).toBe('deleted')
    expect(refundBeforeDelete).toBe(false)
    expect(await cloudRefundRequests().findOne({ _id: unpaid._id })).toBeNull()
  })
})
