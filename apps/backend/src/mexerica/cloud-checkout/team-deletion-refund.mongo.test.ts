import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'
import { deleteTeam } from '@/lib/identity/team-removal'
import { listTeamBoxes } from '@/lib/agent/devices/store'

import { receiveSignal, registerMachine } from '../cloud-stock/machines'
import { linkPaidOrder, reserveMachine } from '../cloud-stock/orders'
import { ensureStockIndexes, stockMachines, stockOrders } from '../cloud-stock/store'
import { cloudCheckouts, cloudRefundRequests, ensureCheckoutIndexes } from './store'
import { prepareTeamDeletion } from './team-deletion'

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

  test('a paid purchase with no delivered computer is queued before deletion', async () => {
    const buyer = await makeTeam()
    const order = await makeOrder(buyer, { paid: true, delivered: false })
    let refundBeforeDelete = false

    expect(
      await deleteTeam(buyer.teamId, buyer.ownerId, undefined, async (teamId) => {
        await prepareTeamDeletion(teamId, async () => undefined, NOW)
        refundBeforeDelete = Boolean(await cloudRefundRequests().findOne({ _id: order._id }))
      }),
    ).toBe('deleted')

    expect(refundBeforeDelete).toBe(true)
    const request = await cloudRefundRequests().findOne({ _id: order._id })
    const deleted = await db()
      .collection('teams')
      .findOne({ _id: new ObjectId(buyer.teamId) })

    expect(request).toMatchObject({ _id: order._id })
    expect(request?.requestedAt).toBeInstanceOf(Date)
    expect(request).not.toHaveProperty('teamId')
    expect(deleted?.deletedAt?.getTime()).toBeGreaterThanOrEqual(request!.requestedAt.getTime())
    expect(await stockOrders().findOne({ _id: order._id })).toMatchObject({
      status: 'reserved',
      refundRequested: true,
    })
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
        await prepareTeamDeletion(teamId, async () => undefined, NOW)
        refundBeforeDelete = Boolean(await cloudRefundRequests().findOne({ _id: unpaid._id }))
      }),
    ).toBe('deleted')
    expect(refundBeforeDelete).toBe(false)
    expect(await cloudRefundRequests().findOne({ _id: unpaid._id })).toBeNull()
  })
})
