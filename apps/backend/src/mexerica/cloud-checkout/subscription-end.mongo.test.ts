import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'
import { deleteTeam } from '@/lib/identity/team-removal'
import { teams } from '@/lib/identity/shared'

import { createCloudSaleSimulator } from '../cloud-sale-simulator/ports'
import { advancePendingBillingActions } from '../cloud-commerce/billing-action-processing'
import { cloudHistory } from '../cloud-history/store'
import { ensureStockIndexes, stockMachines, stockOrders } from '../cloud-stock/store'
import { billingState } from '../gestao/billing-data'
import { CLOUD_STOCK_TEAM_DATA } from '../team-data/cloud-stock-data'

import {
  cloudBillingActions,
  cloudCheckouts,
  cloudOperatorNotices,
  cloudSubscriptionEndings,
  ensureCheckoutIndexes,
} from './store'
import { processSubscriptionEnding } from './subscription-end'
import { advancePendingCheckouts } from './worker'

import type { SalePorts } from './ports'
import type { CheckoutRecord } from './store'

const NOW = new Date()
const minutes = (count: number) => new Date(NOW.getTime() + count * 60_000)
const quote = {
  offerId: 'box-4x8-v1',
  version: 1,
  billingCountry: 'ZZ',
  currency: 'xxx',
  amountMinor: 1,
  interval: 'month' as const,
  planId: 'plan-test',
  priceId: 'price-test',
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('a deleted team stops paying', () => {
  const teamIds: ObjectId[] = []
  const purchases: string[] = []

  async function clean() {
    const ids = teamIds.map((id) => id.toHexString())

    await Promise.all([
      teams().deleteMany({ _id: { $in: teamIds } }),
      stockOrders().deleteMany({ teamId: { $in: ids } }),
      stockMachines().deleteMany({ provider: 'provider-ending' }),
      cloudHistory().deleteMany({ team: { $in: ids } }),
      cloudCheckouts().deleteMany({ _id: { $in: purchases } }),
      cloudBillingActions().deleteMany({ purchaseId: { $in: purchases } }),
      cloudSubscriptionEndings().deleteMany({ _id: { $in: purchases } }),
      cloudOperatorNotices().deleteMany({ orderId: { $in: purchases } }),
    ])
    teamIds.length = 0
    purchases.length = 0
  }

  beforeAll(async () => {
    await connectDb()
    await Promise.all([ensureStockIndexes(), ensureCheckoutIndexes()])
  })
  beforeEach(clean)
  afterAll(async () => {
    await clean()
    await closeDb()
  })

  async function bought(more: Partial<CheckoutRecord> = {}) {
    const team = new ObjectId()
    const owner = new ObjectId()
    const teamId = team.toHexString()
    const _id = `purchase-${teamId}`
    const machineId = crypto.randomUUID()
    const cycle = {
      subscriptionId: `subscription-${teamId}`,
      invoiceId: `invoice-${teamId}`,
      periodStart: minutes(-5),
      periodEnd: minutes(30 * 24 * 60),
    }
    const session = {
      checkoutId: `checkout-${teamId}`,
      url: 'https://checkout.example.test/session',
      stripeCustomerId: `customer-${teamId}`,
      openedAt: minutes(-6),
      expiresAt: minutes(10),
    }

    teamIds.push(team)
    purchases.push(_id)
    await teams().insertOne({
      _id: team,
      ownerID: owner,
      name: 'Fixture team',
      avatarUrl: '',
      contactEmails: [],
      members: [{ userId: owner, role: 'ADMINISTRATOR', joinedAt: NOW }],
      createdAt: NOW,
      updatedAt: NOW,
    })
    await stockMachines().insertOne({
      _id: machineId,
      provider: 'provider-ending',
      providerRef: `reference-${teamId}`,
      region: 'eu',
      generation: 1,
      verified: true,
      blocked: false,
      orderId: _id,
      createdAt: NOW,
    })
    await stockOrders().insertOne({
      _id,
      purchaseId: _id,
      unit: 1,
      teamId,
      userId: owner.toHexString(),
      quote,
      attemptKey: _id,
      machineId,
      generation: 1,
      status: 'linked',
      deviceId: `device-${teamId}`,
      linkedAt: NOW,
      createdAt: NOW,
    })
    await cloudCheckouts().insertOne({
      _id,
      teamId,
      attemptKey: _id,
      machineId,
      generation: 1,
      quote,
      phase: 'linked',
      session,
      cycle,
      confirmedAt: minutes(-4),
      paymentConfirmedAt: minutes(-4),
      checkedAt: NOW,
      createdAt: minutes(-6),
      simulated: {
        session,
        state: 'complete',
        attachKeys: [],
        refundKeys: [],
        invoices: [
          {
            cycle,
            payment: 'paid',
            createdAt: minutes(-6),
            stripe: {
              ...cycle,
              orderId: _id,
              customerId: session.stripeCustomerId,
              quote,
              amountPaidMinor: 1,
              paidAt: minutes(-4),
              settlement: 'paid',
              subscriptionActive: true,
            },
            autumn: {
              ...cycle,
              customerId: teamId,
              planId: quote.planId,
              version: 1,
              granted: true,
            },
          },
        ],
      },
      ...more,
    })

    return { _id, teamId, machineId, remove: () => deleteTeam(teamId, owner.toHexString()) }
  }

  function provider() {
    const { ports } = createCloudSaleSimulator({
      offerContext: async () => null,
      graceMs: 60_000,
      keepMs: 300_000,
      remindBeforeMs: [60_000],
      sessionTtlMs: 900_000,
    })
    const keys: string[] = []
    const people: string[] = []
    const state = { down: false }
    const wrapped: SalePorts = {
      ...ports,
      cancel: async (orderId, when, key) => {
        keys.push(key)
        if (state.down) throw new Error('provider unavailable')

        return ports.cancel!(orderId, when, key)
      },
      notifyOperator: async (kind, orderId) => {
        if (kind === 'needs_person' && purchases.includes(orderId!)) people.push(orderId!)
      },
    }

    return { ports: wrapped, keys, people, state }
  }

  const activeAt = async ({ ports }: { ports: SalePorts }, id: string) => {
    const found = await ports.find(id)

    return found === 'absent' ? 'absent' : found.stripe?.subscriptionActive
  }

  test('the subscription ends with the team and the machine stays held', async () => {
    const purchase = await bought()
    const sale = provider()

    expect(await purchase.remove()).toBe('deleted')
    expect(await cloudSubscriptionEndings().findOne({ _id: purchase._id })).toEqual({
      _id: purchase._id,
      requestedAt: expect.any(Date),
    })
    await advancePendingCheckouts(sale.ports, new Date())
    await advancePendingCheckouts(sale.ports, new Date())
    expect(sale.keys).toHaveLength(1)
    expect(await activeAt(sale, purchase._id)).toBe(false)
    expect(await cloudSubscriptionEndings().findOne({ _id: purchase._id })).toBeNull()
    const after = await cloudCheckouts().findOne({ _id: purchase._id })

    expect(after?.subscriptionEndedAt).toBeInstanceOf(Date)
    expect(billingState(after!)).toBe('ended')
    expect(await cloudHistory().countDocuments({ purchase: purchase._id, kind: 'cancelled' })).toBe(
      1,
    )
    expect((await stockMachines().findOne({ _id: purchase.machineId }))?.orderId).toBe(purchase._id)
    for (const entry of CLOUD_STOCK_TEAM_DATA) await entry.eraseTeam?.(purchase.teamId)
    expect(await cloudSubscriptionEndings().findOne({ _id: purchase._id })).toBeNull()
  })

  test('it is tried until the provider answers, also after the purchase is erased', async () => {
    const purchase = await bought()
    const sale = provider()

    sale.state.down = true
    await purchase.remove()
    expect((await advancePendingCheckouts(sale.ports, new Date())).failed).toContain(purchase._id)
    expect(sale.people).toEqual([])
    await advancePendingCheckouts(sale.ports, minutes(61))
    expect(sale.people).toEqual([purchase._id])
    for (const entry of CLOUD_STOCK_TEAM_DATA) await entry.eraseTeam?.(purchase.teamId)
    expect(await cloudCheckouts().findOne({ _id: purchase._id })).toBeNull()
    const kept = await cloudSubscriptionEndings().findOne({ _id: purchase._id })

    expect(kept).not.toBeNull()
    expect(kept).not.toHaveProperty('teamId')
    sale.state.down = false
    expect(await processSubscriptionEnding(purchase._id, sale.ports, minutes(62))).toBe('ended')
    expect(new Set(sale.keys).size).toBe(1)
    expect(await cloudSubscriptionEndings().findOne({ _id: purchase._id })).toBeNull()
  })

  test('a purchase delivered but never asked for is caught before it is erased', async () => {
    const purchase = await bought()

    await teams().updateOne(
      { _id: new ObjectId(purchase.teamId) },
      { $set: { deletedAt: new Date() } },
    )
    for (const entry of CLOUD_STOCK_TEAM_DATA) await entry.eraseTeam?.(purchase.teamId)
    expect(await cloudCheckouts().findOne({ _id: purchase._id })).toBeNull()
    expect(await cloudSubscriptionEndings().findOne({ _id: purchase._id })).not.toBeNull()
    expect(await processSubscriptionEnding(purchase._id, provider().ports, new Date())).toBe(
      'ended',
    )
  })

  test('a management action still waiting is not sent after the deletion', async () => {
    const purchase = await bought({ billingActionId: 'waiting' })
    const sale = provider()
    let sent = 0

    await cloudBillingActions().insertOne({
      _id: 'waiting',
      purchaseId: purchase._id,
      teamId: purchase.teamId,
      operatorId: 'operator',
      attemptKey: 'waiting',
      idempotencyKey: 'waiting',
      fingerprint: 'waiting',
      reason: 'fixture',
      command: { action: 'undo_cancel' },
      priorStatus: 'ending',
      status: 'pending',
      createdAt: NOW,
    })
    sale.ports.undoCancel = async () => {
      sent += 1

      return { status: 'applied' }
    }
    await purchase.remove()
    await advancePendingBillingActions(sale.ports, new Date(), 300_000)
    expect(sent).toBe(0)
  })

  test('a resume page paid after the deletion is ended too and calls a person', async () => {
    const purchase = await bought({
      resumeAttempt: {
        attemptKey: 'resume',
        keepUntil: minutes(60),
        requestedAt: NOW,
        status: 'open',
      },
    })
    const sale = provider()

    await cloudCheckouts().updateOne(
      { _id: purchase._id },
      { $set: { 'session.resumeKey': 'resume' } },
    )
    await purchase.remove()
    expect(await processSubscriptionEnding(purchase._id, sale.ports, minutes(1))).toBe('waiting')
    const before = (await cloudCheckouts().findOne({ _id: purchase._id }))!.simulated!.invoices[0]!
    const cycle = { ...before.cycle, invoiceId: 'invoice-late', subscriptionId: 'late' }

    await cloudCheckouts().updateOne(
      { _id: purchase._id },
      {
        $push: {
          'simulated.invoices': {
            ...before,
            cycle,
            stripe: { ...before.stripe!, ...cycle, paidAt: minutes(2), subscriptionActive: true },
          },
        },
      },
    )
    expect(await processSubscriptionEnding(purchase._id, sale.ports, minutes(3))).toBe('waiting')
    expect(await activeAt(sale, purchase._id)).toBe(false)
    expect(new Set(sale.keys).size).toBe(2)
    expect(sale.people).toEqual([purchase._id])
    expect(await processSubscriptionEnding(purchase._id, sale.ports, minutes(16))).toBe('ended')
  })

  test('an action already on its way to the provider is watched until it can no longer pay', async () => {
    const purchase = await bought({ billingActionId: 'flying' })
    const sale = provider()
    const reached = Promise.withResolvers<void>()
    const gate = Promise.withResolvers<void>()

    await cloudBillingActions().insertOne({
      _id: 'flying',
      purchaseId: purchase._id,
      teamId: purchase.teamId,
      operatorId: 'operator',
      attemptKey: 'flying',
      idempotencyKey: 'flying',
      fingerprint: 'flying',
      reason: 'fixture',
      command: { action: 'undo_cancel' },
      priorStatus: 'ending',
      status: 'pending',
      createdAt: NOW,
    })
    sale.ports.undoCancel = async () => {
      reached.resolve()
      await gate.promise
      const before = (await cloudCheckouts().findOne({ _id: purchase._id }))!.simulated!
        .invoices[0]!
      const cycle = { ...before.cycle, invoiceId: 'invoice-new', subscriptionId: 'new' }
      const stripe = {
        ...before.stripe!,
        ...cycle,
        paidAt: new Date(),
        subscriptionActive: true,
      }

      await cloudCheckouts().updateOne(
        { _id: purchase._id },
        { $push: { 'simulated.invoices': { ...before, cycle, stripe } } },
      )

      return { status: 'applied' }
    }
    const flying = advancePendingBillingActions(sale.ports, new Date(), 300_000)

    await reached.promise
    await purchase.remove()
    await advancePendingCheckouts(sale.ports, new Date())
    expect(await activeAt(sale, purchase._id)).toBe(false)
    gate.resolve()
    await flying
    expect(await activeAt(sale, purchase._id)).toBe(true)
    await advancePendingCheckouts(sale.ports, minutes(5))
    expect(await activeAt(sale, purchase._id)).toBe(false)
    expect(sale.people).toEqual([purchase._id])
    await advancePendingCheckouts(sale.ports, minutes(12))
    expect(await cloudSubscriptionEndings().findOne({ _id: purchase._id })).toBeNull()
  })

  test.each([
    ['open', 'provider_mismatch'],
    ['released', 'paid_after_release'],
  ] as const)('a payment never matched to an %s purchase is ended too', async (phase, review) => {
    const purchase = await bought({ phase, review })
    const sale = provider()
    const unset = { confirmedAt: '', paymentConfirmedAt: '' } as const

    await cloudCheckouts().updateOne({ _id: purchase._id }, { $unset: unset })
    await stockOrders().updateOne(
      { _id: purchase._id },
      { $set: { status: 'reserved' }, $unset: { deviceId: '', linkedAt: '' } },
    )
    await purchase.remove()
    expect(await processSubscriptionEnding(purchase._id, sale.ports, new Date())).toBe('ended')
    expect(await activeAt(sale, purchase._id)).toBe(false)
  })

  test('a page nobody paid asks for no end', async () => {
    const purchase = await bought({ phase: 'open', review: 'payment_not_confirmed' })
    const unset = { confirmedAt: '', paymentConfirmedAt: '' } as const

    await cloudCheckouts().updateOne({ _id: purchase._id }, { $unset: unset })
    await stockOrders().updateOne({ _id: purchase._id }, { $set: { status: 'reserved' } })
    await purchase.remove()
    expect(await cloudSubscriptionEndings().findOne({ _id: purchase._id })).toBeNull()
  })
})
