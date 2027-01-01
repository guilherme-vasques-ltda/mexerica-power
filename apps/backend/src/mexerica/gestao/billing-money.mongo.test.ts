import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

import { paymentIdOf } from '../cloud-checkout/payment-id'
import { requestSubscriptionEndings } from '../cloud-checkout/subscription-end'
import {
  cloudBillingActions,
  cloudCheckouts,
  cloudOperatorNotices,
  cloudSubscriptionEndings,
  ensureCheckoutIndexes,
} from '../cloud-checkout/store'
import { advancePendingBillingActions } from '../cloud-commerce/billing-action-processing'
import { advanceCloudRenewal } from '../cloud-commerce/renewal-events'
import { bindingOf } from '../cloud-commerce/renewal-state'
import { createCloudSaleSimulator } from '../cloud-sale-simulator/ports'
import { cloudHistory } from '../cloud-history/store'
import { ensureStockIndexes, stockMachines, stockOrders } from '../cloud-stock/store'
import { CLOUD_STOCK_TEAM_DATA } from '../team-data/cloud-stock-data'

import { NOW, OWNER_TOKEN, setup, signedRequest } from './app-test-support'
import { billingSummary } from './billing-data'

import type { SalePorts } from '../cloud-checkout/ports'
import type { CheckoutRecord } from '../cloud-checkout/store'
import type { CloudSubscription } from '../cloud-commerce/renewal'

const TEAM = 'Fixture paying team'
const DAY = 24 * 60 * 60_000
const PAID = 10
const at = (ms: number) => new Date(NOW.getTime() + ms)
const quote = {
  offerId: 'fixture-offer',
  version: 1,
  billingCountry: 'ZZ',
  currency: 'xxx',
  amountMinor: PAID,
  interval: 'month' as const,
  planId: 'fixture-plan',
  priceId: 'fixture-price',
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('money and credits from management', () => {
  const made: string[] = []
  const previousMode = config.mexericaCloudSale.mode

  beforeAll(async () => {
    config.mexericaCloudSale.mode = 'simulated'
    await connectDb()
    await Promise.all([ensureStockIndexes(), ensureCheckoutIndexes()])
  })
  afterEach(async () => {
    const purchases = made.map((id) => `paying-${id}`)

    await Promise.all([
      teams().deleteMany({ _id: { $in: made.map((id) => new ObjectId(id)) } }),
      cloudCheckouts().deleteMany({ teamId: { $in: made } }),
      cloudBillingActions().deleteMany({ purchaseId: { $in: purchases } }),
      cloudOperatorNotices().deleteMany({ orderId: { $in: purchases } }),
      stockOrders().deleteMany({ teamId: { $in: made } }),
      cloudHistory().deleteMany({ team: { $in: made } }),
      cloudSubscriptionEndings().deleteMany({ _id: { $in: purchases } }),
      stockMachines().deleteMany({ provider: 'fixture-paying' }),
    ])
    made.length = 0
  })
  afterAll(async () => {
    config.mexericaCloudSale.mode = previousMode
    await closeDb()
  })

  async function bought(more: Partial<CheckoutRecord> = {}) {
    const team = new ObjectId()
    const teamId = team.toHexString()
    const user = new ObjectId()
    const userId = user.toHexString()
    const _id = `paying-${teamId}`
    const machineId = `machine-${_id}`
    const deviceId = `device-${teamId}`
    const cycle = {
      subscriptionId: `subscription-${teamId}`,
      invoiceId: `invoice-${teamId}`,
      periodStart: at(-DAY),
      periodEnd: at(29 * DAY),
    }

    made.push(teamId)
    await teams().insertOne({
      _id: team,
      ownerID: user,
      name: TEAM,
      avatarUrl: '',
      contactEmails: [],
      members: [{ userId: user, role: 'ADMINISTRATOR', joinedAt: NOW }],
      createdAt: NOW,
      updatedAt: NOW,
    })
    await stockMachines().insertOne({
      _id: machineId,
      provider: 'fixture-paying',
      providerRef: _id,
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
      userId,
      quote,
      attemptKey: _id,
      machineId,
      generation: 1,
      status: 'linked',
      deviceId,
      linkedAt: NOW,
      createdAt: NOW,
    })
    const allocation = { _id, teamId, userId, machineId, generation: 1, quote, deviceId }
    const subscription: CloudSubscription = {
      allocation,
      allocations: [allocation],
      stripeCustomerId: `customer-${teamId}`,
      cycle,
      graceUntil: at(30 * DAY),
      status: 'active',
      review: false,
    }
    const { stripeCustomerId, ...renewal } = subscription
    const session = {
      checkoutId: `checkout-${teamId}`,
      url: 'https://payments.example.test/session',
      stripeCustomerId,
      openedAt: cycle.periodStart,
      expiresAt: at(-DAY + 60_000),
    }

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
      confirmedAt: cycle.periodStart,
      paymentConfirmedAt: cycle.periodStart,
      renewal: {
        ...renewal,
        allocations: [allocation],
        binding: bindingOf(subscription),
        revision: 1,
        checkedAt: at(-1),
        pending: [],
      },
      checkedAt: NOW,
      createdAt: cycle.periodStart,
      simulated: {
        session,
        state: 'complete',
        attachKeys: [],
        refundKeys: [],
        invoices: [
          {
            cycle,
            payment: 'paid',
            createdAt: cycle.periodStart,
            stripe: {
              ...cycle,
              orderId: _id,
              customerId: stripeCustomerId,
              quote,
              amountPaidMinor: PAID,
              paidAt: cycle.periodStart,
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

    return { _id, teamId, paymentId: paymentIdOf(cycle.invoiceId) }
  }

  type Bought = Awaited<ReturnType<typeof bought>>

  function panel(change: (ports: SalePorts) => Partial<SalePorts> = () => ({})) {
    const simulator = createCloudSaleSimulator({
      offerContext: async () => null,
      graceMs: DAY,
      keepMs: DAY,
      remindBeforeMs: [60_000],
      sessionTtlMs: 900_000,
    })
    const ports = { ...simulator.ports, ...change(simulator.ports) }
    const app = setup({
      data: {
        billing: {
          enabled: () => true,
          ports: () => ports,
          keepMs: () => DAY,
          ask: async () => ({ ticket: 'fixture' }) as never,
          take: async (_asker, _answer, expected) =>
            ({
              action: expected.actions[0],
              targetId: JSON.stringify((JSON.parse(expected.content!) as string[]).slice(0, 2)),
            }) as never,
        },
      },
    }).app
    const post = async (path: string, body: object) => {
      const response = await app.fetch(
        signedRequest(path, { method: 'POST', session: OWNER_TOKEN, body: JSON.stringify(body) }),
      )

      return { status: response.status, body: (await response.json()) as Record<string, unknown> }
    }
    const show = async (body: object) => {
      const shown = await post('/v1/billing/preview', body)

      expect(shown.status).toBe(200)

      return {
        ...body,
        fingerprint: shown.body.fingerprint,
        expiresAt: shown.body.expiresAt,
        ticket: 'fixture',
        response: {},
      }
    }
    const act = async (body: object) => post('/v1/billing/act', await show(body))

    return { ports, post, show, act }
  }

  const common = ({ _id, teamId }: Bought) => ({
    teamId,
    purchaseId: _id,
    attemptKey: `attempt-${randomUUID()}`,
    teamName: TEAM,
    reason: 'Agreed with the customer',
  })
  const refund = (sale: Bought, amountMinor: number) => ({
    ...common(sale),
    action: 'refund',
    paymentId: sale.paymentId,
    amountMinor,
  })
  const saleOf = async ({ _id }: Bought) => (await cloudCheckouts().findOne({ _id }))!
  const invoiceOf = async (sale: Bought) => (await saleOf(sale)).simulated!.invoices[0]!
  const renew = async (sale: Bought) =>
    advanceCloudRenewal(
      sale._id,
      {
        graceMs: DAY,
        keepMs: DAY,
        read: async () => {
          const { cycle, stripe, autumn } = await invoiceOf(sale)

          return { cycle, stripe, autumn }
        },
      },
      NOW,
    )

  test('refunds add up to what was paid and never beyond, and the subscription goes on', async () => {
    const sale = await bought()
    const gestao = panel()
    const first = await gestao.show(refund(sale, 4))

    expect(await gestao.post('/v1/billing/act', first)).toMatchObject({
      status: 200,
      body: { status: 'done', amountMinor: 4 },
    })
    expect((await gestao.post('/v1/billing/act', first)).status).toBe(200)
    expect((await invoiceOf(sale)).refundedMinor).toBe(4)
    expect(await gestao.post('/v1/billing/preview', refund(sale, 7))).toMatchObject({
      status: 409,
      body: { error: { code: 'amount_too_high' } },
    })
    const rest = refund(sale, 6)

    expect((await gestao.post('/v1/billing/preview', rest)).body.refund).toMatchObject({
      paidMinor: PAID,
      refundedMinor: 4,
    })
    expect((await gestao.act(rest)).status).toBe(200)
    await renew(sale)
    expect((await saleOf(sale)).renewal).toMatchObject({ status: 'active', review: false })
    expect(await cloudHistory().countDocuments({ purchase: sale._id, kind: 'refunded' })).toBe(2)
    expect((await gestao.post('/v1/billing/preview', refund(sale, 1))).status).toBe(409)
  })

  test('the balance is what was granted once, shown on the customer and before another grant', async () => {
    const sale = await bought()
    const gestao = panel()
    const grant = (credits: number) => ({ ...common(sale), action: 'grant_credits', credits })
    const balance = async (one = gestao) =>
      (await one.post('/v1/billing/customer', { teamId: sale.teamId, purchaseId: sale._id })).body
        .credits

    expect(await balance()).toEqual({ monthly: null, purchased: 0 })
    const first = await gestao.show(grant(30))

    expect((await gestao.post('/v1/billing/act', first)).status).toBe(200)
    expect((await gestao.post('/v1/billing/act', first)).status).toBe(200)
    expect(await balance()).toEqual({ monthly: null, purchased: 30 })
    const again = grant(5)

    expect((await gestao.post('/v1/billing/preview', again)).body.credits).toEqual({
      monthly: null,
      purchased: 30,
    })
    expect((await gestao.act(again)).status).toBe(200)
    expect(await balance()).toEqual({ monthly: null, purchased: 35 })

    // Paying to use again opens another page for the same purchase.
    await gestao.ports.attach({
      idempotencyKey: randomUUID(),
      attach: { checkoutSessionParams: { clientReferenceId: sale._id } },
    } as never)
    expect((await saleOf(sale)).simulated?.state).toBe('open')
    expect(await balance()).toEqual({ monthly: null, purchased: 35 })

    const silent = panel(() => ({ creditBalance: () => Promise.reject(new Error('down')) }))

    expect(await balance(silent)).toBeNull()
    expect((await silent.act(grant(1))).status).toBe(200)
    expect(await balance()).toEqual({ monthly: null, purchased: 36 })
  })

  test('a balance that changed after the preview does not stop the grant', async () => {
    const sale = await bought()
    let purchased = 3
    const gestao = panel(() => ({
      creditBalance: () => Promise.resolve({ monthly: null, purchased: purchased++ }),
    }))

    expect(
      (await gestao.act({ ...common(sale), action: 'grant_credits', credits: 2 })).status,
    ).toBe(200)
  })

  test('a refund made elsewhere still calls for a person', async () => {
    const sale = await bought()

    expect((await panel().act(refund(sale, 4))).status).toBe(200)
    await cloudCheckouts().updateOne(
      { _id: sale._id },
      { $set: { 'simulated.invoices.0.stripe.settlement': 'refunded' } },
    )
    await renew(sale)
    expect((await saleOf(sale)).renewal?.review).toBe(true)
  })

  test('of two refunds shown together only one is made', async () => {
    const sale = await bought()
    const gestao = panel()
    const shown = [await gestao.show(refund(sale, 5)), await gestao.show(refund(sale, 5))]

    expect((await gestao.post('/v1/billing/act', shown[0]!)).status).toBe(200)
    expect(await gestao.post('/v1/billing/act', shown[1]!)).toMatchObject({
      status: 409,
      body: { error: { code: 'changed' } },
    })
    expect((await invoiceOf(sale)).refundedMinor).toBe(5)
  })

  test.each(['before', 'after'] as const)(
    'an answer lost %s the provider acted is asked again with the same key',
    async (moment) => {
      const sale = await bought()
      const keys: string[] = []
      const gestao = panel((ports) => ({
        refundPayment: async (...args) => {
          keys.push(args[3])
          if (keys.length === 1 && moment === 'after') await ports.refundPayment!(...args)
          if (keys.length === 1) throw new Error('no answer')

          return ports.refundPayment!(...args)
        },
      }))

      expect((await gestao.act(refund(sale, PAID))).status).toBe(202)
      expect(await gestao.post('/v1/billing/preview', refund(sale, 1))).toMatchObject({
        body: { error: { code: 'busy' } },
      })
      await renew(sale)
      expect((await saleOf(sale)).renewal?.review).toBe(false)
      // The team may go meanwhile: its money is still returned.
      await requestSubscriptionEndings(sale.teamId, NOW)
      await advancePendingBillingActions(gestao.ports, NOW, DAY)
      expect(new Set(keys).size).toBe(1)
      expect((await invoiceOf(sale)).refundedMinor).toBe(PAID)
      expect((await saleOf(sale)).billingActionId).toBeUndefined()
    },
  )

  test('a refusal by the provider is final and leaves the purchase free', async () => {
    const sale = await bought()
    const gestao = panel(() => ({ refundPayment: async () => ({ status: 'refused' }) }))
    const shown = await gestao.show(refund(sale, PAID))

    for (let turn = 0; turn < 2; turn += 1)
      expect(await gestao.post('/v1/billing/act', shown)).toMatchObject({
        status: 409,
        body: { error: { code: 'provider_refused' } },
      })
    const after = await saleOf(sale)

    expect(after.billingActionId).toBeUndefined()
    expect(after.operatorRefunds).toEqual([])
    expect(await cloudHistory().countDocuments({ purchase: sale._id })).toBe(0)
    expect((await panel().act(refund(sale, 1))).status).toBe(200)
  })

  test('a deleted team gets its money back, confirmed by its id', async () => {
    const sale = await bought({ phase: 'closed' })
    const gestao = panel()

    await teams().updateOne({ _id: new ObjectId(sale.teamId) }, { $set: { deletedAt: NOW } })
    expect((await gestao.post('/v1/billing/preview', refund(sale, 1))).status).toBe(409)
    expect((await gestao.act({ ...refund(sale, 1), teamName: sale.teamId })).status).toBe(200)
  })

  test('a late payment still running is ended, returned and settled', async () => {
    const sale = await bought({ paymentReview: 'payment_after_keep_until' })
    const gestao = panel()
    const keepUntil = at(DAY / 2)

    await cloudCheckouts().updateOne(
      { _id: sale._id },
      { $set: { 'renewal.status': 'retained', 'renewal.keepUntil': keepUntil } },
    )
    expect((await gestao.act({ ...common(sale), action: 'cancel', when: 'now' })).status).toBe(200)
    expect((await saleOf(sale)).renewal?.keepUntil).toEqual(keepUntil)
    expect((await gestao.act(refund(sale, PAID))).status).toBe(200)
    expect(
      (await gestao.act({ ...common(sale), action: 'resolve_payment', how: 'settled' })).status,
    ).toBe(200)
    expect((await saleOf(sale)).paymentReview).toBeUndefined()
  })

  test('of two equal credits shown together only one is granted', async () => {
    const sale = await bought()
    const gestao = panel()
    const credits = () => ({ ...common(sale), action: 'grant_credits', credits: 5 })
    const shown = [await gestao.show(credits()), await gestao.show(credits())]

    expect((await gestao.post('/v1/billing/act', shown[0]!)).status).toBe(200)
    expect(await gestao.post('/v1/billing/act', shown[1]!)).toMatchObject({
      status: 409,
      body: { error: { code: 'changed' } },
    })
  })

  test('a disputed payment is not returned', async () => {
    const sale = await bought()

    await cloudCheckouts().updateOne(
      { _id: sale._id },
      { $set: { 'simulated.invoices.0.stripe.settlement': 'disputed' } },
    )
    expect(await panel().post('/v1/billing/preview', refund(sale, 1))).toMatchObject({
      status: 409,
      body: { error: { code: 'payment_disputed' } },
    })
  })

  test('a refused cancellation stays under way, and a kept purchase has none to ask', async () => {
    const sale = await bought()
    const gestao = panel(() => ({ cancel: async () => ({ status: 'refused' }) }))
    const cancel = () => ({ ...common(sale), action: 'cancel', when: 'now' })

    expect((await gestao.act(cancel())).status).toBe(202)
    expect((await saleOf(sale)).billingActionId).toBeDefined()
    const kept = await bought()

    await cloudCheckouts().updateOne(
      { _id: kept._id },
      { $set: { 'renewal.status': 'retained', 'renewal.keepUntil': at(DAY) } },
    )
    expect(
      await gestao.post('/v1/billing/preview', { ...common(kept), action: 'cancel', when: 'now' }),
    ).toMatchObject({ status: 409, body: { error: { code: 'subscription_changed' } } })
  })

  test.each(['applied', 'refused'] as const)(
    'a refund unanswered when its team is erased is still followed until it is %s',
    async (status) => {
      const sale = await bought()
      const keys: string[] = []
      const called: (string | null)[] = []
      let answer: 'pending' | typeof status = 'pending'
      const gestao = panel(() => ({
        refundPayment: async (_orderId, _paymentId, _amount, key) => {
          keys.push(key)

          return { status: answer }
        },
        notifyOperator: async (kind, orderId) => {
          if (kind === 'needs_person') called.push(orderId)
        },
      }))

      expect((await gestao.act(refund(sale, PAID))).status).toBe(202)
      const later = at(60 * 60_000)

      for (let pass = 0; pass < 2; pass += 1)
        await advancePendingBillingActions(gestao.ports, later, DAY)
      expect(called).toEqual([sale._id])
      expect(
        (await billingSummary(later)).waiting.find(({ purchaseId }) => purchaseId === sale._id),
      ).toMatchObject({ reason: 'action_unanswered', actions: [] })
      for (const entry of CLOUD_STOCK_TEAM_DATA) await entry.eraseTeam?.(sale.teamId)
      const [left] = await cloudBillingActions().find({ purchaseId: sale._id }).toArray()

      expect(left).toMatchObject({ teamId: '', operatorId: '', reason: '', status: 'pending' })
      answer = status
      await advancePendingBillingActions(gestao.ports, later, DAY)
      expect(new Set(keys).size).toBe(1)
      expect(await cloudBillingActions().countDocuments({ purchaseId: sale._id })).toBe(0)
      expect(called).toHaveLength(status === 'refused' ? 2 : 1)
    },
  )

  test('a refund asked while the team is being erased is not left behind', async () => {
    const sale = await bought()
    const gestao = panel(() => ({ refundPayment: async () => ({ status: 'pending' }) }))

    await teams().updateOne({ _id: new ObjectId(sale.teamId) }, { $set: { deletedAt: NOW } })
    const shown = await gestao.show({ ...refund(sale, 1), teamName: sale.teamId })
    const answers: number[] = []

    for (const entry of CLOUD_STOCK_TEAM_DATA) {
      await entry.eraseTeam?.(sale.teamId)
      if (['mexerica_cloud_checkouts', 'mexerica_cloud_billing_actions'].includes(entry.collection))
        answers.push((await gestao.post('/v1/billing/act', shown)).status)
    }
    expect(answers).toEqual([404, 404])
    expect(await cloudBillingActions().countDocuments({ teamId: sale.teamId })).toBe(0)
  })

  test('credits are granted once, and only whole amounts are accepted', async () => {
    const sale = await bought()
    const granted = new Map<string, number>()
    const gestao = panel(() => ({
      grantCredits: async (_teamId, _orderId, credits, key) => {
        granted.set(key, credits)
        if (granted.size === 1 && !granted.has('answered')) {
          granted.set('answered', 0)
          throw new Error('no answer')
        }

        return { status: 'applied' }
      },
    }))
    const body = { ...common(sale), action: 'grant_credits', credits: 25 }

    for (const credits of [0, -1, 1.5, 1_000_001])
      expect((await gestao.post('/v1/billing/preview', { ...body, credits })).status).toBe(400)
    const shown = await gestao.show(body)

    expect((await gestao.post('/v1/billing/act', shown)).status).toBe(202)
    await advancePendingBillingActions(gestao.ports, NOW, DAY)
    expect(await gestao.post('/v1/billing/act', shown)).toMatchObject({
      status: 200,
      body: { status: 'done', credits: 25 },
    })
    granted.delete('answered')
    expect([...granted.values()]).toEqual([25])
    expect(
      await cloudHistory().findOne({ purchase: sale._id, kind: 'credits_granted' }),
    ).toMatchObject({ credits: 25, actor: 'operator' })
  })
})
