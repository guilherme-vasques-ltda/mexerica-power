import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { ObjectId } from 'mongodb'

import { agentDevices } from '@/lib/agent/devices/store'
import { closeDb, connectDb, withTransaction } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

import { reclaimStockMachine } from '../cloud-stock/reclaim'
import { linkPaidOrder, reserveMachine } from '../cloud-stock/orders'
import { receiveSignal, registerMachine } from '../cloud-stock/machines'
import { STOCK_OFFER, stockMachines, stockOrders } from '../cloud-stock/store'
import { reserveForCheckout } from '../cloud-checkout/reserve'
import { releaseCheckout } from '../cloud-checkout/checkout-transitions'
import { flag } from '../cloud-checkout/flag'
import { cloudCheckouts } from '../cloud-checkout/store'
import { renewalRecord } from '../cloud-commerce/renewal-record'
import { startCloudSubscription } from '../cloud-commerce/renewal'
import { CLOUD_HISTORY, appendCloudHistory, cloudHistory, ensureCloudHistoryIndexes } from './store'
import { MEXERICA_TEAM_DATA } from '../team-data/registry'

import type { RetainedPaymentPort, SalePorts } from '../cloud-checkout/ports'
import type { CheckoutRecord } from '../cloud-checkout/store'
import type { SessionDeps } from '../cloud-binding/sessions'

const now = new Date('2099-06-01T12:00:00Z')
const quote = {
  offerId: STOCK_OFFER.id,
  version: 1,
  billingCountry: 'ZZ',
  currency: 'xxx',
  amountMinor: 11,
  interval: 'month' as const,
  planId: 'fixture-plan',
  priceId: 'fixture-price',
}
const machines: string[] = []
const teamsCreated: ObjectId[] = []
const orders = new Set<string>()
const noSessions: SessionDeps = {
  bus: { publish: async () => undefined } as never,
  presence: { get: async () => false } as never,
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('cloud purchase history', () => {
  const team = new ObjectId().toHexString()
  const purchase = `purchase-${team}`
  const registryEntry = MEXERICA_TEAM_DATA.find((entry) => entry.collection === CLOUD_HISTORY)!

  async function clean() {
    const teamIds = [...teamsCreated]
    const teamHex = teamIds.map((id) => id.toHexString())

    await Promise.all([
      cloudHistory().deleteMany({ team: { $in: [team, ...teamHex] } }),
      cloudCheckouts().deleteMany({ _id: { $in: [...orders] } }),
      stockOrders().deleteMany({ teamId: { $in: teamHex } }),
      stockMachines().deleteMany({ _id: { $in: machines } }),
      agentDevices().deleteMany({ 'box.teamId': { $in: teamHex } }),
      teams().deleteMany({ _id: { $in: teamIds } }),
    ])
    teamsCreated.length = 0
    machines.length = 0
    orders.clear()
  }

  beforeEach(async () => {
    await connectDb()
    await clean()
    await ensureCloudHistoryIndexes()
  })

  afterAll(async () => {
    await clean()
    await closeDb()
  })

  async function teamFixture() {
    const _id = new ObjectId()
    const userId = new ObjectId()

    teamsCreated.push(_id)
    await teams().insertOne({
      _id,
      name: 'Fixture team',
      avatarUrl: '',
      ownerID: userId,
      contactEmails: [],
      members: [{ userId, role: 'ADMINISTRATOR', joinedAt: now }],
      createdAt: now,
      updatedAt: now,
    })

    return { teamId: _id.toHexString(), userId: userId.toHexString() }
  }

  async function machineFixture() {
    const providerRef = `reference-${randomUUID()}`
    const machineId = await registerMachine(
      { provider: 'fixture-provider', providerRef, region: STOCK_OFFER.region },
      now,
    )

    machines.push(machineId)
    await stockMachines().updateOne(
      { _id: machineId },
      {
        $set: {
          verified: true,
          healthy: true,
          size: { vcpus: 4, memoryGb: 8, diskGb: 80 },
          lastSignalAt: now,
        },
      },
    )

    return { machineId, providerRef }
  }

  test('a failed payment seen after the purchase was erased writes nothing', async () => {
    const record: CheckoutRecord = {
      _id: purchase,
      teamId: team,
      attemptKey: purchase,
      machineId: 'machine-erased',
      generation: 1,
      quote,
      phase: 'open',
      checkedAt: now,
      createdAt: now,
    }
    const failed = () => flag(record, 'payment_failed', {} as SalePorts, now, false, 'invoice-1')

    orders.add(purchase)
    await cloudCheckouts().insertOne(record)
    await failed()
    expect(await cloudHistory().countDocuments({ purchase, kind: 'payment_failed' })).toBe(1)
    await cloudCheckouts().deleteOne({ _id: purchase })
    await cloudHistory().deleteMany({ team })
    await failed()
    expect(await cloudHistory().countDocuments({ purchase })).toBe(0)
  })

  test('a provider event delivered twice is recorded once', async () => {
    const event = {
      purchase,
      team,
      kind: 'paid' as const,
      time: now,
      actor: 'provider' as const,
      idempotencyKey: 'provider-event-1',
      paymentQuote: { version: 1, currency: 'brl', amountMinor: 11 },
    }

    await withTransaction(async (session) => {
      await appendCloudHistory(event, session)
      await appendCloudHistory(event, session)
    })

    expect(
      await cloudHistory().countDocuments({ purchase, idempotencyKey: event.idempotencyKey }),
    ).toBe(1)
  })

  test('a resumed payment keeps its newer quote without changing older history', async () => {
    await withTransaction(async (session) => {
      await appendCloudHistory(
        {
          purchase,
          team,
          kind: 'paid',
          time: now,
          actor: 'provider',
          idempotencyKey: 'invoice-original',
          paymentQuote: { version: 1, currency: 'xxx', amountMinor: 11 },
        },
        session,
      )
      await appendCloudHistory(
        {
          purchase,
          team,
          kind: 'resumed',
          time: new Date(now.getTime() + 1),
          actor: 'provider',
          idempotencyKey: 'invoice-resumed',
          paymentQuote: { version: 2, currency: 'yyy', amountMinor: 22 },
        },
        session,
      )
    })

    const events = await cloudHistory().find({ purchase }).sort({ time: 1 }).toArray()

    expect(events[0]?.paymentQuote).toEqual({ version: 1, currency: 'xxx', amountMinor: 11 })
    expect(events[1]?.paymentQuote).toEqual({ version: 2, currency: 'yyy', amountMinor: 22 })
  })

  test('history stays after a released reservation and a reclaimed machine', async () => {
    const reservedTeam = await teamFixture()
    const freeMachine = await machineFixture()
    const attemptKey = `reserve-${randomUUID()}`
    const reserved = await reserveForCheckout(
      {
        ...reservedTeam,
        attemptKey,
        quote,
        expiresAt: new Date(now.getTime() + 10_000),
      },
      now,
    )

    orders.add(reserved._id)

    await releaseCheckout(reserved._id, 'pending', now)
    expect(
      await cloudHistory().findOne({ purchase: reserved._id, kind: 'reserved' }),
    ).not.toBeNull()
    expect(await stockOrders().findOne({ _id: reserved._id })).toBeNull()
    expect(await stockMachines().findOne({ _id: freeMachine.machineId })).not.toHaveProperty(
      'orderId',
    )
    await stockMachines().deleteOne({ _id: freeMachine.machineId })

    const customerTeam = await teamFixture()
    const heldMachine = await machineFixture()
    const saleOrder = await reserveMachine(
      { ...customerTeam, attemptKey: `paid-${randomUUID()}`, quote },
      now,
    )

    orders.add(saleOrder._id)
    const paidAt = new Date(now.getTime() - 1_000)
    const periodEnd = new Date(now.getTime() + 60_000)
    const linked = await linkPaidOrder(
      saleOrder._id,
      async () => ({
        paid: true,
        granted: true,
        quote,
        periodStart: paidAt,
        periodEnd,
      }),
      now,
    )
    const session = {
      checkoutId: `checkout-${saleOrder._id}`,
      url: 'https://checkout.example.test/session',
      stripeCustomerId: `customer-${saleOrder._id}`,
      openedAt: paidAt,
      expiresAt: periodEnd,
    }
    const cycle = {
      subscriptionId: `subscription-${saleOrder._id}`,
      invoiceId: `invoice-${saleOrder._id}`,
      periodStart: paidAt,
      periodEnd,
    }
    const sale = {
      _id: saleOrder._id,
      teamId: customerTeam.teamId,
      attemptKey: saleOrder.attemptKey,
      machineId: linked.machineId,
      generation: linked.generation,
      quote,
      phase: 'linked' as const,
      session,
      cycle,
      confirmedAt: now,
      paymentConfirmedAt: now,
      checkedAt: now,
      createdAt: now,
    }
    const subscription = startCloudSubscription(linked, sale, 5_000)

    if (!subscription) throw new Error('Expected a paid fixture subscription')
    const renewal = renewalRecord(
      undefined,
      { ...subscription, status: 'retained' },
      ['retain'],
      now,
      5_000,
    )

    await cloudCheckouts().insertOne({ ...sale, renewal })
    await stockOrders().updateOne(
      { _id: linked._id },
      { $set: { access: { revision: 1, suspendedAt: now } } },
    )
    const provider: RetainedPaymentPort = {
      find: async () => ({
        ...session,
        state: 'expired',
        payment: 'none',
        cycle: {
          ...cycle,
          invoiceId: `invoice-next-${saleOrder._id}`,
          periodStart: periodEnd,
          periodEnd: new Date(periodEnd.getTime() + 60_000),
        },
        stripe: null,
        autumn: null,
      }),
      notifyOperator: async () => undefined,
    }

    await reclaimStockMachine(
      { id: 'fixture-operator', role: 'owner' },
      heldMachine.machineId,
      heldMachine.providerRef,
      new Date(renewal.keepUntil!.getTime() + 1),
      noSessions,
      provider,
    )

    expect(await cloudHistory().find({ purchase: saleOrder._id }).toArray()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'delivered' }),
        expect.objectContaining({ kind: 'reclaimed' }),
        expect.objectContaining({ kind: 'ended' }),
      ]),
    )
    expect(await stockOrders().findOne({ _id: linked._id })).toMatchObject({ status: 'closed' })
    expect(await stockMachines().findOne({ _id: heldMachine.machineId })).not.toHaveProperty(
      'orderId',
    )
  })

  test('team erasure removes its entries', async () => {
    await withTransaction((session) =>
      appendCloudHistory(
        {
          purchase,
          team,
          kind: 'reserved',
          time: now,
          actor: 'customer',
          idempotencyKey: 'reserve-attempt-1',
        },
        session,
      ),
    )

    await registryEntry.eraseTeam?.(team)
    expect(await cloudHistory().countDocuments({ team })).toBe(0)
  })
})
