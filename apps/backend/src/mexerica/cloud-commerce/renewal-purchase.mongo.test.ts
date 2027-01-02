import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentDevices, insertBoxAgentDevice } from '@/lib/agent/devices/store'
import { closeDb, connectDb, db, withTransaction } from '@/lib/db'

import { agentMachines } from '../cloud-agent/store'
import { confirmIsolation, rotateIdentity, startRelocation } from '../cloud-binding/relocation'
import { applyRenewalAccess } from '../cloud-binding/renewal-access'
import { advanceCheckout } from '../cloud-checkout/reconcile'
import { ensureCheckoutIndexes, cloudCheckouts } from '../cloud-checkout/store'
import { ensureStockIndexes, stockMachines, stockOrders } from '../cloud-stock/store'

import { deliverRenewalAction } from './renewal-delivery'
import { advanceCloudRenewal } from './renewal-events'
import { readLinkedSubscription, rebindRenewal } from './renewal-state'

import type { CheckoutRecord } from '../cloud-checkout/store'
import type { StockQuote } from '../cloud-stock/commerce'
import type { StockOrder } from '../cloud-stock/store'
import type { ProviderCheckout, SalePorts } from '../cloud-checkout/ports'
import type { RenewalPorts } from './renewal-events'
import type { SessionDeps } from '../cloud-binding/sessions'

const enabled = Boolean(process.env.TEST_MONGODB_URI)
const BASE = new Date('2099-03-20T12:00:00.000Z')
const at = (minutes: number) => new Date(BASE.getTime() + minutes * 60_000)
const teamIds: ObjectId[] = []
const agentMachineIds: string[] = []
const agentDeviceIds: string[] = []
const operator = { id: new ObjectId().toHexString(), role: 'owner' as const }
const quote: StockQuote = {
  offerId: 'synthetic-offer',
  version: 1,
  billingCountry: 'BR',
  currency: 'brl',
  amountMinor: 15,
  interval: 'year',
  planId: 'synthetic-plan',
  priceId: 'synthetic-year',
  units: 3,
}
const initialCycle = {
  subscriptionId: 'synthetic-subscription',
  invoiceId: 'synthetic-invoice-initial',
  periodStart: at(-20),
  periodEnd: at(0),
}
const session = {
  checkoutId: 'synthetic-checkout',
  url: 'https://checkout.invalid/synthetic',
  stripeCustomerId: 'synthetic-customer',
  openedAt: at(-19),
  expiresAt: at(-1),
}
const applySessions = {
  bus: { publish: async () => undefined },
  presence: { get: async () => null },
} as unknown as SessionDeps

async function makePurchase(units: number, legacy = false) {
  const team = new ObjectId()
  const userId = new ObjectId().toHexString()
  const purchaseId = randomUUID()
  const machineDocs = Array.from({ length: units }, () => ({
    _id: randomUUID(),
    provider: 'synthetic-provider',
    providerRef: randomUUID(),
    region: 'eu',
    generation: 1,
    verified: true,
    blocked: false,
    healthy: true,
    lastSignalAt: at(0),
    size: { vcpus: 4, memoryGb: 8, diskGb: 80 },
    createdAt: at(-20),
  }))
  const oldQuote = { ...quote }

  delete oldQuote.units
  const orders: StockOrder[] = machineDocs.map((machine, index) => ({
    _id: index === 0 ? purchaseId : randomUUID(),
    ...(legacy ? {} : { purchaseId, unit: index + 1 }),
    teamId: team.toHexString(),
    userId,
    attemptKey: 'synthetic-attempt',
    machineId: machine._id,
    generation: 1,
    quote: legacy ? oldQuote : quote,
    status: 'linked',
    deviceId: randomUUID(),
    createdAt: at(-20),
    expiresAt: at(100),
    linkedAt: at(-19),
  }))

  teamIds.push(team)
  const owner = new ObjectId(userId)

  await db()
    .collection('teams')
    .insertOne({
      _id: team,
      ownerID: owner,
      members: [{ userId: owner, role: 'ADMINISTRATOR', joinedAt: at(-20) }],
    })
  await stockMachines().insertMany(
    machineDocs.map((machine, index) => ({ ...machine, orderId: orders[index]!._id })),
  )
  await stockOrders().insertMany(orders)

  const sale: CheckoutRecord = {
    _id: purchaseId,
    teamId: team.toHexString(),
    attemptKey: 'synthetic-attempt',
    machineId: orders[0]!.machineId,
    generation: 1,
    quote: legacy ? oldQuote : quote,
    ...(legacy
      ? {}
      : {
          units: orders.map((order, index) => ({
            orderId: order._id,
            unit: index + 1,
            machineId: order.machineId,
            generation: order.generation,
          })),
        }),
    phase: 'linked',
    session,
    cycle: initialCycle,
    confirmedAt: at(-18),
    checkedAt: at(-1),
    createdAt: at(-20),
  }

  await cloudCheckouts().insertOne(sale)

  return { team, orders, purchaseId, sale }
}

function renewalPorts(orders: StockOrder[], teamId: string): RenewalPorts {
  const order = orders[0]!
  const cycle = {
    subscriptionId: initialCycle.subscriptionId,
    invoiceId: 'synthetic-invoice-renewed',
    periodStart: initialCycle.periodEnd,
    periodEnd: at(1_440),
  }

  return {
    graceMs: 0,
    keepMs: 60_000,
    read: async () => ({
      cycle,
      stripe: {
        ...cycle,
        orderId: order._id,
        customerId: session.stripeCustomerId,
        quote: order.quote,
        amountPaidMinor: order.quote.amountMinor,
        paidAt: at(0),
        settlement: 'paid',
        subscriptionActive: true,
      },
      autumn: {
        ...cycle,
        customerId: teamId,
        planId: order.quote.planId,
        version: order.quote.version,
        granted: true,
      },
    }),
  }
}

async function deliverAll(purchaseId: string, count: number, now: Date) {
  const delivered: string[] = []

  for (let index = 0; index < count; index++) {
    const applied = await deliverRenewalAction(
      purchaseId,
      async (command) => {
        await applyRenewalAccess(command, now, applySessions)
        delivered.push(command.orderId)
      },
      now,
      60_000,
    )

    expect(applied).toBe(true)
  }

  expect(await deliverRenewalAction(purchaseId, async () => undefined, now, 60_000)).toBe(false)

  return delivered
}

describe.skipIf(!enabled)('purchase-wide renewals and legacy orders', () => {
  beforeAll(async () => {
    await connectDb()
    await ensureStockIndexes()
    await ensureCheckoutIndexes()
  })

  beforeEach(async () => {
    await Promise.all([
      stockMachines().deleteMany({}),
      stockOrders().deleteMany({}),
      cloudCheckouts().deleteMany({}),
      db()
        .collection('agent_devices')
        .deleteMany({ deviceId: { $in: agentDeviceIds } }),
      agentMachines().deleteMany({ _id: { $in: agentMachineIds } }),
    ])
    agentDeviceIds.length = 0
    agentMachineIds.length = 0
  })

  afterAll(async () => {
    await Promise.all([
      stockMachines().deleteMany({}),
      stockOrders().deleteMany({}),
      cloudCheckouts().deleteMany({}),
      db()
        .collection('agent_devices')
        .deleteMany({ deviceId: { $in: agentDeviceIds } }),
      agentMachines().deleteMany({ _id: { $in: agentMachineIds } }),
      db()
        .collection('teams')
        .deleteMany({ _id: { $in: teamIds } }),
    ])
    await closeDb()
  })

  test('suspension and resume apply once to each unit in a purchase', async () => {
    const purchase = await makePurchase(3)

    expect(
      await advanceCloudRenewal(
        purchase.purchaseId,
        { graceMs: 0, keepMs: 60_000, read: async () => null },
        at(0),
      ),
    ).toBe(true)
    const suspended = await deliverAll(purchase.purchaseId, 3, at(1))

    expect(new Set(suspended)).toEqual(new Set(purchase.orders.map((order) => order._id)))
    const suspendedOrders = await stockOrders()
      .find({ $or: [{ purchaseId: purchase.purchaseId }, { _id: purchase.purchaseId }] })
      .toArray()

    expect(
      suspendedOrders.every((order) => order.access?.suspendedAt?.getTime() === at(1).getTime()),
    ).toBe(true)
    await Promise.all(
      purchase.orders.map((order) =>
        stockMachines().updateOne({ _id: order.machineId }, { $set: { lastSignalAt: at(2) } }),
      ),
    )

    expect(
      await advanceCloudRenewal(
        purchase.purchaseId,
        renewalPorts(purchase.orders, purchase.team.toHexString()),
        at(2),
      ),
    ).toBe(true)
    const resumed = await deliverAll(purchase.purchaseId, 3, at(2))
    const resumedOrders = await stockOrders().find({ purchaseId: purchase.purchaseId }).toArray()

    expect(new Set(resumed)).toEqual(new Set(purchase.orders.map((order) => order._id)))
    expect(
      resumedOrders.every((order) => order.access?.revision === 2 && !order.access.suspendedAt),
    ).toBe(true)
    expect(
      await advanceCloudRenewal(
        purchase.purchaseId,
        renewalPorts(purchase.orders, purchase.team.toHexString()),
        at(3),
      ),
    ).toBe(true)
    expect(
      (await cloudCheckouts().findOne({ _id: purchase.purchaseId }))?.renewal?.pending,
    ).toEqual([])
  })

  test('a partial purchase suspends delivered units and a later unit follows that period', async () => {
    const purchase = await makePurchase(3)
    const later = purchase.orders[1]!

    await stockOrders().updateOne(
      { _id: later._id },
      { $set: { status: 'reserved', linkIssue: 'machine_unavailable' }, $unset: { deviceId: '' } },
    )
    await cloudCheckouts().updateOne({ _id: purchase.purchaseId }, { $set: { phase: 'open' } })

    expect(
      await advanceCloudRenewal(
        purchase.purchaseId,
        { graceMs: 0, keepMs: 60_000, read: async () => null },
        at(0),
      ),
    ).toBe(true)
    expect(await deliverAll(purchase.purchaseId, 2, at(1))).toEqual(
      purchase.orders.filter(({ _id }) => _id !== later._id).map(({ _id }) => _id),
    )
    expect(
      await stockOrders().countDocuments({
        status: 'linked',
        _id: { $ne: later._id },
        'access.suspendedAt': at(1),
      }),
    ).toBe(2)

    await stockOrders().updateOne(
      { _id: later._id, status: 'reserved' },
      {
        $set: { status: 'linked', deviceId: randomUUID(), linkedAt: at(2) },
        $unset: { linkIssue: '' },
      },
    )
    await cloudCheckouts().updateOne({ _id: purchase.purchaseId }, { $set: { phase: 'linked' } })

    expect(
      await advanceCloudRenewal(
        purchase.purchaseId,
        { graceMs: 0, keepMs: 60_000, read: async () => null },
        at(2),
      ),
    ).toBe(true)
    const deliveredLater: string[] = []

    expect(
      await deliverRenewalAction(
        purchase.purchaseId,
        async (command) => {
          await applyRenewalAccess(command, at(3), applySessions)
          deliveredLater.push(command.orderId)
        },
        at(3),
        60_000,
      ),
    ).toBe(true)
    expect(deliveredLater).toEqual([later._id])
    expect(await stockOrders().findOne({ _id: later._id })).toMatchObject({
      status: 'linked',
      access: { suspendedAt: at(3) },
    })
  })

  test('relocating a delivered unit rebinds the partial renewal', async () => {
    const purchase = await makePurchase(3)
    const primary = purchase.orders[0]!
    const waiting = purchase.orders[1]!
    const newMachineId = randomUUID()

    await cloudCheckouts().updateOne({ _id: purchase.purchaseId }, { $set: { phase: 'open' } })
    await stockOrders().updateOne(
      { _id: waiting._id },
      { $set: { status: 'reserved', linkIssue: 'machine_unavailable' }, $unset: { deviceId: '' } },
    )
    expect(
      await advanceCloudRenewal(
        purchase.purchaseId,
        { graceMs: 0, keepMs: 60_000, read: async () => null },
        at(0),
      ),
    ).toBe(true)

    await stockMachines().updateOne(
      { _id: primary.machineId, orderId: primary._id },
      { $set: { blocked: true }, $unset: { orderId: '' } },
    )
    await stockMachines().insertOne({
      _id: newMachineId,
      provider: 'synthetic-provider',
      providerRef: randomUUID(),
      region: 'eu',
      generation: 1,
      verified: true,
      blocked: false,
      healthy: true,
      lastSignalAt: at(1),
      size: { vcpus: 4, memoryGb: 8, diskGb: 80 },
      orderId: primary._id,
      createdAt: at(0),
    })
    const moved = { ...primary, machineId: newMachineId }

    await stockOrders().updateOne({ _id: primary._id }, { $set: { machineId: newMachineId } })
    await withTransaction((session) => rebindRenewal(primary, moved, session))

    const rebound = await cloudCheckouts().findOne({ _id: purchase.purchaseId })

    expect(rebound?.renewal?.allocations?.find(({ _id }) => _id === primary._id)).toMatchObject({
      machineId: newMachineId,
    })
    expect(await deliverAll(purchase.purchaseId, 2, at(1))).toEqual([
      primary._id,
      purchase.orders[2]!._id,
    ])
  })

  test('an unhealthy unit does not block ready units from resuming', async () => {
    const purchase = await makePurchase(3)

    expect(
      await advanceCloudRenewal(
        purchase.purchaseId,
        { graceMs: 0, keepMs: 60_000, read: async () => null },
        at(0),
      ),
    ).toBe(true)
    await deliverAll(purchase.purchaseId, 3, at(1))
    const first = purchase.orders[0]!

    await stockMachines().updateOne(
      { _id: first.machineId },
      { $set: { healthy: false, lastSignalAt: at(2) } },
    )
    await Promise.all(
      purchase.orders
        .slice(1)
        .map((order) =>
          stockMachines().updateOne({ _id: order.machineId }, { $set: { lastSignalAt: at(2) } }),
        ),
    )
    expect(
      await advanceCloudRenewal(
        purchase.purchaseId,
        renewalPorts(purchase.orders, purchase.team.toHexString()),
        at(2),
      ),
    ).toBe(true)
    const resumed: string[] = []

    for (let index = 0; index < 2; index++) {
      expect(
        await deliverRenewalAction(
          purchase.purchaseId,
          async (command) => {
            await applyRenewalAccess(command, at(2), applySessions)
            resumed.push(command.orderId)
          },
          at(2),
          60_000,
        ),
      ).toBe(true)
    }
    expect(new Set(resumed)).toEqual(new Set(purchase.orders.slice(1).map(({ _id }) => _id)))
    expect(
      await deliverRenewalAction(purchase.purchaseId, async () => undefined, at(2), 60_000),
    ).toBe(false)

    await stockMachines().updateOne(
      { _id: first.machineId },
      { $set: { healthy: true, lastSignalAt: at(3) } },
    )
    expect(
      await deliverRenewalAction(
        purchase.purchaseId,
        async (command) => {
          await applyRenewalAccess(command, at(3), applySessions)
          resumed.push(command.orderId)
        },
        at(3),
        60_000,
      ),
    ).toBe(true)
    expect(
      await deliverRenewalAction(purchase.purchaseId, async () => undefined, at(3), 60_000),
    ).toBe(false)
    expect(new Set(resumed)).toEqual(new Set(purchase.orders.map(({ _id }) => _id)))
    const orders = await stockOrders().find({ purchaseId: purchase.purchaseId }).toArray()

    expect(orders.every((order) => order.access?.revision === 2 && !order.access.suspendedAt)).toBe(
      true,
    )
  })

  test('an expired failed delivery gives the other units their turn', async () => {
    const purchase = await makePurchase(3)
    const [first, second, third] = purchase.orders
    let firstDisconnected = false
    const sessions = {
      bus: { publish: async () => undefined },
      presence: {
        get: async (_userId: string, deviceId: string) =>
          deviceId === first!.deviceId && !firstDisconnected ? true : null,
      },
      timeoutMs: 0,
    } as unknown as SessionDeps
    const attempts: string[] = []
    const leaseMs = 1_000
    const firstTry = at(1)
    const apply = (now: Date) => async (command: Parameters<typeof applyRenewalAccess>[0]) => {
      attempts.push(command.orderId)
      await applyRenewalAccess(command, now, sessions)
    }

    expect(
      await advanceCloudRenewal(
        purchase.purchaseId,
        { graceMs: 0, keepMs: 60_000, read: async () => null },
        at(0),
      ),
    ).toBe(true)
    await expect(
      deliverRenewalAction(purchase.purchaseId, apply(firstTry), firstTry, leaseMs),
    ).rejects.toMatchObject({ code: 'revocation_unconfirmed' })
    expect(
      await deliverRenewalAction(purchase.purchaseId, apply(firstTry), firstTry, leaseMs),
    ).toBe(false)
    const afterFirstLease = new Date(firstTry.getTime() + leaseMs + 1)

    expect(
      await deliverRenewalAction(
        purchase.purchaseId,
        apply(afterFirstLease),
        afterFirstLease,
        leaseMs,
      ),
    ).toBe(true)
    expect(
      await deliverRenewalAction(
        purchase.purchaseId,
        apply(afterFirstLease),
        afterFirstLease,
        leaseMs,
      ),
    ).toBe(true)
    await expect(
      deliverRenewalAction(purchase.purchaseId, apply(afterFirstLease), afterFirstLease, leaseMs),
    ).rejects.toMatchObject({ code: 'revocation_unconfirmed' })
    firstDisconnected = true
    const afterSecondLease = new Date(afterFirstLease.getTime() + leaseMs + 1)

    expect(
      await deliverRenewalAction(
        purchase.purchaseId,
        apply(afterSecondLease),
        afterSecondLease,
        leaseMs,
      ),
    ).toBe(true)
    expect(
      await deliverRenewalAction(
        purchase.purchaseId,
        apply(afterSecondLease),
        afterSecondLease,
        leaseMs,
      ),
    ).toBe(false)
    expect(attempts).toEqual([first!._id, second!._id, third!._id, first!._id, first!._id])
    const orders = await stockOrders().find({ purchaseId: purchase.purchaseId }).toArray()

    expect(orders.every((order) => order.access?.revision === 1 && order.access.suspendedAt)).toBe(
      true,
    )
  })

  test('a renewal pass between deliveries keeps the turn of the other units', async () => {
    const purchase = await makePurchase(3)
    const [first, second, third] = purchase.orders
    const sessions = {
      bus: { publish: async () => undefined },
      presence: {
        get: async (_userId: string, deviceId: string) =>
          deviceId === first!.deviceId ? true : null,
      },
      timeoutMs: 0,
    } as unknown as SessionDeps
    const attempts: string[] = []

    for (let minute = 1; minute <= 4; minute++) {
      const now = at(minute)

      expect(
        await advanceCloudRenewal(
          purchase.purchaseId,
          { graceMs: 0, keepMs: 60_000, read: async () => null },
          now,
        ),
      ).toBe(true)
      await deliverRenewalAction(
        purchase.purchaseId,
        async (command) => {
          attempts.push(command.orderId)
          await applyRenewalAccess(command, now, sessions)
        },
        now,
        30_000,
      ).catch((error: { code?: string }) => expect(error.code).toBe('revocation_unconfirmed'))
    }

    expect(attempts).toEqual([first!._id, second!._id, third!._id, first!._id])
    const orders = await stockOrders()
      .find({ _id: { $in: [second!._id, third!._id] } })
      .toArray()

    expect(orders.every((order) => order.access?.suspendedAt)).toBe(true)
  })

  test('a newer machine generation waits for only that unit during suspend and resume', async () => {
    const purchase = await makePurchase(3)
    const [first, waiting, third] = purchase.orders

    await stockMachines().updateOne({ _id: waiting!.machineId }, { $inc: { generation: 1 } })
    expect(
      await advanceCloudRenewal(
        purchase.purchaseId,
        { graceMs: 0, keepMs: 60_000, read: async () => null },
        at(0),
      ),
    ).toBe(true)
    const suspended: string[] = []

    for (let index = 0; index < 2; index++) {
      expect(
        await deliverRenewalAction(
          purchase.purchaseId,
          async (command) => {
            await applyRenewalAccess(command, at(1), applySessions)
            suspended.push(command.orderId)
          },
          at(1),
          60_000,
        ),
      ).toBe(true)
    }
    expect(new Set(suspended)).toEqual(new Set([first!._id, third!._id]))
    expect(
      await deliverRenewalAction(purchase.purchaseId, async () => undefined, at(1), 60_000),
    ).toBe(false)
    const suspendedRenewal = await cloudCheckouts().findOne({ _id: purchase.purchaseId })

    expect(suspendedRenewal?.renewal?.pending).toEqual([
      expect.objectContaining({ kind: 'suspend', orderId: waiting!._id }),
    ])

    await Promise.all(
      [first!, third!].map((order) =>
        stockMachines().updateOne({ _id: order.machineId }, { $set: { lastSignalAt: at(2) } }),
      ),
    )
    expect(
      await advanceCloudRenewal(
        purchase.purchaseId,
        renewalPorts(purchase.orders, purchase.team.toHexString()),
        at(2),
      ),
    ).toBe(true)
    const resumed: string[] = []

    for (let index = 0; index < 2; index++) {
      expect(
        await deliverRenewalAction(
          purchase.purchaseId,
          async (command) => {
            await applyRenewalAccess(command, at(2), applySessions)
            resumed.push(command.orderId)
          },
          at(2),
          60_000,
        ),
      ).toBe(true)
    }
    expect(new Set(resumed)).toEqual(new Set([first!._id, third!._id]))
    const resumedRenewal = await cloudCheckouts().findOne({ _id: purchase.purchaseId })

    expect(resumedRenewal?.renewal?.pending).toEqual([
      expect.objectContaining({ kind: 'resume', orderId: waiting!._id }),
    ])
    expect(
      await deliverRenewalAction(purchase.purchaseId, async () => undefined, at(2), 60_000),
    ).toBe(false)
  })

  test('every delivered allocation suspends and resumes when any unit is waiting', async () => {
    for (const waitingIndex of [0, 1, 2]) {
      const purchase = await makePurchase(3)
      const waiting = purchase.orders[waitingIndex]!
      const delivered = purchase.orders.filter((order) => order._id !== waiting._id)

      await stockMachines().updateOne({ _id: waiting.machineId }, { $inc: { generation: 1 } })
      expect(
        await advanceCloudRenewal(
          purchase.purchaseId,
          { graceMs: 0, keepMs: 60_000, read: async () => null },
          at(0),
        ),
      ).toBe(true)
      const suspended: string[] = []

      while (suspended.length < delivered.length) {
        expect(
          await deliverRenewalAction(
            purchase.purchaseId,
            async (command) => {
              await applyRenewalAccess(command, at(1), applySessions)
              suspended.push(command.orderId)
            },
            at(1),
            60_000,
          ),
        ).toBe(true)
      }
      expect(new Set(suspended)).toEqual(new Set(delivered.map((order) => order._id)))
      expect(
        (await cloudCheckouts().findOne({ _id: purchase.purchaseId }))?.renewal?.pending,
      ).toEqual([expect.objectContaining({ kind: 'suspend', orderId: waiting._id })])

      await Promise.all(
        delivered.map((order) =>
          stockMachines().updateOne({ _id: order.machineId }, { $set: { lastSignalAt: at(2) } }),
        ),
      )
      expect(
        await advanceCloudRenewal(
          purchase.purchaseId,
          renewalPorts(purchase.orders, purchase.team.toHexString()),
          at(2),
        ),
      ).toBe(true)
      const resumed: string[] = []

      while (resumed.length < delivered.length) {
        expect(
          await deliverRenewalAction(
            purchase.purchaseId,
            async (command) => {
              await applyRenewalAccess(command, at(2), applySessions)
              resumed.push(command.orderId)
            },
            at(2),
            60_000,
          ),
        ).toBe(true)
      }
      expect(new Set(resumed)).toEqual(new Set(delivered.map((order) => order._id)))
    }
  })

  test('an open purchase rebinds a moved first unit while another unit waits', async () => {
    const purchase = await makePurchase(3)
    const primary = purchase.orders[0]!
    const waiting = purchase.orders[1]!
    const oldMachineId = primary.machineId
    const newMachineId = randomUUID()

    await cloudCheckouts().updateOne({ _id: purchase.purchaseId }, { $set: { phase: 'open' } })
    await stockOrders().updateOne(
      { _id: waiting._id },
      { $set: { status: 'reserved', linkIssue: 'machine_unavailable' }, $unset: { deviceId: '' } },
    )
    await stockMachines().updateOne({ _id: waiting.machineId }, { $set: { healthy: false } })
    await stockMachines().updateOne(
      { _id: oldMachineId, orderId: primary._id },
      { $set: { blocked: true }, $unset: { orderId: '' } },
    )
    await stockMachines().insertOne({
      _id: newMachineId,
      provider: 'synthetic-provider',
      providerRef: randomUUID(),
      region: 'eu',
      generation: 1,
      verified: true,
      blocked: false,
      healthy: true,
      lastSignalAt: at(1),
      size: { vcpus: 4, memoryGb: 8, diskGb: 80 },
      orderId: primary._id,
      createdAt: at(0),
    })
    const moved = { ...primary, machineId: newMachineId, generation: 1 }

    await stockOrders().updateOne(
      { _id: primary._id },
      { $set: { machineId: moved.machineId, generation: moved.generation } },
    )
    await withTransaction((session) => rebindRenewal(primary, moved, session))
    const rebound = await cloudCheckouts().findOne({ _id: purchase.purchaseId })

    expect(rebound).toMatchObject({ phase: 'open', machineId: newMachineId })
    expect(rebound?.units).toHaveLength(3)
    expect(rebound?.units?.[0]).toMatchObject({ orderId: primary._id, machineId: newMachineId })
    expect(rebound?.units?.[1]?.orderId).toBe(waiting._id)
    expect(rebound?.renewal).toBeUndefined()

    await stockMachines().updateOne(
      { _id: waiting.machineId },
      { $set: { healthy: true, lastSignalAt: at(1) } },
    )
    const found: ProviderCheckout = {
      ...session,
      state: 'complete',
      payment: 'paid',
      cycle: initialCycle,
      stripe: {
        ...initialCycle,
        orderId: purchase.purchaseId,
        customerId: session.stripeCustomerId,
        quote: purchase.sale.quote,
        amountPaidMinor: purchase.sale.quote.amountMinor,
        paidAt: at(-18),
        settlement: 'paid',
        subscriptionActive: true,
      },
      autumn: {
        ...initialCycle,
        customerId: purchase.team.toHexString(),
        planId: purchase.sale.quote.planId,
        version: purchase.sale.quote.version,
        granted: true,
      },
    }
    const ports: SalePorts = {
      environment: 'test',
      verify: { stripe: () => null, autumn: () => null },
      offer: async () => {
        throw new Error('Unused test port')
      },
      preview: async () => {
        throw new Error('Unused test port')
      },
      attach: async () => undefined,
      find: async () => found,
      refund: async () => 'pending',
      notifyOperator: async () => undefined,
    }

    await advanceCheckout(purchase.purchaseId, ports, at(-1))
    const deliveredWaiter = await stockOrders().findOne({ _id: waiting._id })

    agentDeviceIds.push(deliveredWaiter!.deviceId!)

    expect((await cloudCheckouts().findOne({ _id: purchase.purchaseId }))?.phase).toBe('linked')
    expect(
      await stockOrders().countDocuments({ purchaseId: purchase.purchaseId, status: 'linked' }),
    ).toBe(3)
  })

  test('a moved unit rebinds a renewal after another unit linked since it was saved', async () => {
    const purchase = await makePurchase(3)
    const primary = purchase.orders[0]!
    const late = purchase.orders[2]!

    await cloudCheckouts().updateOne({ _id: purchase.purchaseId }, { $set: { phase: 'open' } })
    await stockOrders().updateOne(
      { _id: late._id },
      { $set: { status: 'reserved' }, $unset: { deviceId: '' } },
    )
    expect(
      await advanceCloudRenewal(
        purchase.purchaseId,
        renewalPorts(purchase.orders, purchase.team.toHexString()),
        at(0),
      ),
    ).toBe(true)
    expect(
      (await cloudCheckouts().findOne({ _id: purchase.purchaseId }))?.renewal?.allocations,
    ).toHaveLength(2)
    await stockOrders().updateOne(
      { _id: late._id, status: 'reserved' },
      { $set: { status: 'linked', deviceId: randomUUID(), linkedAt: at(1) } },
    )
    await cloudCheckouts().updateOne({ _id: purchase.purchaseId }, { $set: { phase: 'linked' } })

    const targetMachineId = randomUUID()
    const moved = { ...primary, machineId: targetMachineId }

    await stockMachines().updateOne(
      { _id: primary.machineId, orderId: primary._id },
      { $set: { blocked: true }, $unset: { orderId: '' } },
    )
    await stockMachines().insertOne({
      _id: targetMachineId,
      provider: 'synthetic-provider',
      providerRef: randomUUID(),
      region: 'eu',
      generation: primary.generation,
      verified: true,
      blocked: false,
      healthy: true,
      lastSignalAt: at(1),
      size: { vcpus: 4, memoryGb: 8, diskGb: 80 },
      orderId: primary._id,
      createdAt: at(1),
    })
    await stockOrders().updateOne({ _id: primary._id }, { $set: { machineId: targetMachineId } })
    await withTransaction((session) => rebindRenewal(primary, moved, session))

    const rebound = await cloudCheckouts().findOne({ _id: purchase.purchaseId })
    const linked = rebound && (await readLinkedSubscription(rebound, 0))

    expect(rebound?.renewal?.allocations).toHaveLength(3)
    expect(linked?.subscription.allocations).toHaveLength(3)
  })

  test('a relocating unit suspends on its new install after the other units', async () => {
    const purchase = await makePurchase(3)
    const moving = purchase.orders[2]!
    const oldDeviceId = moving.deviceId!
    const targetMachineId = randomUUID()
    const targetGeneration = 1

    await insertBoxAgentDevice(
      moving.userId,
      {
        deviceId: oldDeviceId,
        label: 'Synthetic computer',
        platform: 'linux',
        allowLocalExec: false,
        box: { provider: 'stock', teamId: moving.teamId },
      },
      undefined,
      false,
    )
    agentDeviceIds.push(oldDeviceId)
    await stockMachines().insertOne({
      _id: targetMachineId,
      provider: 'synthetic-provider',
      providerRef: randomUUID(),
      region: 'eu',
      generation: targetGeneration,
      verified: true,
      blocked: false,
      healthy: true,
      lastSignalAt: at(1),
      size: { vcpus: 4, memoryGb: 8, diskGb: 80 },
      createdAt: at(-1),
    })
    await agentMachines().insertOne({
      _id: targetMachineId,
      generation: targetGeneration,
      publicKey: randomUUID(),
    })
    agentMachineIds.push(targetMachineId)
    const move = {
      teamId: purchase.team.toHexString(),
      orderId: moving._id,
      target: { machineId: targetMachineId, generation: targetGeneration },
      restoreId: 'synthetic-relocation',
    }

    await startRelocation(operator, move, at(-1))
    expect(
      await advanceCloudRenewal(
        purchase.purchaseId,
        { graceMs: 0, keepMs: 60_000, read: async () => null },
        at(0),
      ),
    ).toBe(true)
    for (const order of purchase.orders.slice(0, 2)) {
      expect(
        await deliverRenewalAction(
          purchase.purchaseId,
          (command) => applyRenewalAccess(command, at(1), applySessions),
          at(1),
          60_000,
        ),
      ).toBe(true)
      expect((await stockOrders().findOne({ _id: order._id }))?.access?.suspendedAt).toEqual(at(1))
    }
    expect(
      await deliverRenewalAction(purchase.purchaseId, async () => undefined, at(1), 60_000),
    ).toBe(false)
    expect((await stockOrders().findOne({ _id: moving._id }))?.access).toBeUndefined()

    await confirmIsolation(
      operator,
      move,
      { method: 'powered_off', reference: 'synthetic-proof' },
      async () => true,
      at(1),
    )
    await rotateIdentity(operator, move, at(2))
    const moved = await stockOrders().findOne({ _id: moving._id })

    expect(moved).toMatchObject({ machineId: targetMachineId, generation: targetGeneration })
    expect(moved?.deviceId).not.toBe(oldDeviceId)
    // Made before computers were marked for the Agent alone: the move does not reserve it.
    const movedBox = (await agentDevices().findOne({ deviceId: moved?.deviceId }))?.box

    expect(movedBox?.provider).toBe('stock')
    expect(movedBox?.agentOnly).toBeUndefined()
    agentDeviceIds.push(moved!.deviceId!)
    let delivered: { orderId: string; machineId: string; generation: number } | undefined

    expect(
      await deliverRenewalAction(
        purchase.purchaseId,
        async (command) => {
          delivered = command
          await applyRenewalAccess(command, at(2), applySessions)
        },
        at(2),
        60_000,
      ),
    ).toBe(true)
    expect(delivered).toMatchObject({
      orderId: moving._id,
      machineId: targetMachineId,
      generation: targetGeneration,
    })
    expect((await stockOrders().findOne({ _id: moving._id }))?.access?.suspendedAt).toEqual(at(2))
    expect(
      await deliverRenewalAction(purchase.purchaseId, async () => undefined, at(2), 60_000),
    ).toBe(false)
  })

  test('a relocating one-unit purchase keeps its previous renewal pause', async () => {
    const purchase = await makePurchase(1)
    const order = purchase.orders[0]!

    await stockOrders().updateOne(
      { _id: order._id },
      {
        $set: {
          relocation: {
            target: { machineId: randomUUID(), generation: 1 },
            restoreId: 'synthetic-relocation',
            startedAt: at(0),
          },
        },
      },
    )
    await stockMachines().updateOne({ _id: order.machineId }, { $inc: { generation: 1 } })

    expect(
      await advanceCloudRenewal(
        purchase.purchaseId,
        { graceMs: 0, keepMs: 60_000, read: async () => null },
        at(0),
      ),
    ).toBe(false)
    expect((await cloudCheckouts().findOne({ _id: purchase.purchaseId }))?.renewal).toBeUndefined()
  })

  test('an old one-unit order without purchaseId or unit still reads, renews, and suspends', async () => {
    const purchase = await makePurchase(1, true)
    const sale = purchase.sale
    const resumedCycle = renewalPorts(purchase.orders, purchase.team.toHexString())
    const initial = await readLinkedSubscription(sale, 0)

    expect(initial?.subscription.status).toBe('active')
    expect(await advanceCloudRenewal(purchase.purchaseId, resumedCycle, at(0))).toBe(true)
    const renewed = await cloudCheckouts().findOne({ _id: purchase.purchaseId })

    expect(renewed?.renewal?.cycle).toEqual(
      expect.objectContaining({ invoiceId: 'synthetic-invoice-renewed' }),
    )
    expect(renewed?.renewal?.pending).toEqual([])
    expect(
      await advanceCloudRenewal(
        purchase.purchaseId,
        { graceMs: 0, keepMs: 60_000, read: async () => null },
        at(1_440),
      ),
    ).toBe(true)
    const suspended = await deliverAll(purchase.purchaseId, 1, at(1_441))
    const order = await stockOrders().findOne({ _id: purchase.orders[0]!._id })

    expect(suspended).toEqual([purchase.orders[0]!._id])
    expect(order).toMatchObject({ status: 'linked', access: { revision: 2 } })
    expect(order?.access?.suspendedAt).toEqual(at(1_441))
  })
})
