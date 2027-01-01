import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

import { receiveSaleEvent } from '../cloud-checkout/events'
import { processRefundRequest } from '../cloud-checkout/refund'
import { noteFailedRefunds } from '../cloud-checkout/refund-failed'
import { watchRetainedPayment } from '../cloud-checkout/retained-payment'
import {
  cloudBillingActions,
  cloudCheckouts,
  cloudOperatorNotices,
  cloudRefundRequests,
  ensureCheckoutIndexes,
} from '../cloud-checkout/store'
import { advanceCloudRenewal } from '../cloud-commerce/renewal-events'
import { bindingOf } from '../cloud-commerce/renewal-state'
import { customerSubscription } from '../cloud-customer/status'
import { cloudHistory } from '../cloud-history/store'
import { ensureStockIndexes, stockMachines, stockOrders } from '../cloud-stock/store'

import { NOW, OWNER_TOKEN, setup, signedRequest } from './app-test-support'
import { billingSummary } from './billing-data'

import type { ProviderCheckout, SalePorts } from '../cloud-checkout/ports'
import type { CheckoutRecord, RenewalRecord } from '../cloud-checkout/store'
import type { CloudSubscription } from '../cloud-commerce/renewal'

const TEAM = 'Fixture stopped team'
const DAY = 24 * 60 * 60_000
const at = (ms: number) => new Date(NOW.getTime() + ms)
const quote = {
  offerId: 'fixture-offer',
  version: 1,
  billingCountry: 'ZZ',
  currency: 'xxx',
  amountMinor: 1,
  interval: 'month' as const,
  planId: 'fixture-plan',
  priceId: 'fixture-price',
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('purchases stopped for a person', () => {
  const made: string[] = []
  const previousMode = config.mexericaCloudSale.mode

  beforeAll(async () => {
    config.mexericaCloudSale.mode = 'simulated'
    await connectDb()
    await Promise.all([ensureStockIndexes(), ensureCheckoutIndexes()])
  })
  afterEach(async () => {
    await Promise.all([
      teams().deleteMany({ _id: { $in: made.map((id) => new ObjectId(id)) } }),
      ...[cloudCheckouts(), cloudBillingActions(), stockOrders()].map((rows) =>
        rows.deleteMany({ teamId: { $in: made } } as never),
      ),
      cloudHistory().deleteMany({ team: { $in: made } }),
      cloudRefundRequests().deleteMany({ _id: { $in: made.map((id) => `stopped-${id}`) } }),
      cloudOperatorNotices().deleteMany({ orderId: { $in: made.map((id) => `stopped-${id}`) } }),
      stockMachines().deleteMany({ provider: 'fixture-stopped' }),
    ])
    made.length = 0
  })
  afterAll(async () => {
    config.mexericaCloudSale.mode = previousMode
    await closeDb()
  })

  /** One delivered computer, and one still waiting when `waiting`. */
  async function stopped(
    more: Partial<CheckoutRecord>,
    { waiting = false, status = 'retained' as RenewalRecord['status'] } = {},
  ) {
    const team = new ObjectId()
    const teamId = team.toHexString()
    const userId = new ObjectId()
    const _id = `stopped-${teamId}`

    made.push(teamId)
    await teams().insertOne({
      _id: team,
      ownerID: userId,
      name: TEAM,
      avatarUrl: '',
      contactEmails: [],
      members: [{ userId, role: 'ADMINISTRATOR', joinedAt: NOW }],
      createdAt: NOW,
      updatedAt: NOW,
    })
    for (const unit of waiting ? [1, 2] : [1]) {
      const orderId = unit === 1 ? _id : `${_id}-2`

      await stockMachines().insertOne({
        _id: `machine-${orderId}`,
        provider: 'fixture-stopped',
        providerRef: orderId,
        region: 'eu',
        generation: 1,
        verified: true,
        blocked: false,
        orderId,
        createdAt: NOW,
      })
      await stockOrders().insertOne({
        _id: orderId,
        purchaseId: _id,
        unit,
        teamId,
        userId: userId.toHexString(),
        quote,
        attemptKey: _id,
        machineId: `machine-${orderId}`,
        generation: 1,
        createdAt: NOW,
        ...(unit === 1
          ? { status: 'linked', deviceId: `device-${teamId}`, linkedAt: NOW }
          : { status: 'reserved', deliveryPaused: true }),
      })
    }
    const cycle = {
      subscriptionId: `subscription-${teamId}`,
      invoiceId: `invoice-${teamId}`,
      periodStart: at(-40 * DAY),
      periodEnd: at(-10 * DAY),
    }
    const allocation = {
      _id,
      teamId,
      userId: userId.toHexString(),
      machineId: `machine-${_id}`,
      generation: 1,
      quote,
      deviceId: `device-${teamId}`,
    }
    const subscription: CloudSubscription = {
      allocation,
      allocations: [allocation],
      stripeCustomerId: `customer-${teamId}`,
      cycle,
      graceUntil: at(-9 * DAY),
      status,
      review: false,
      ...(status === 'retained' ? { keepUntil: at(-DAY) } : {}),
    }
    const { stripeCustomerId, ...renewal } = subscription
    const sale: CheckoutRecord = {
      _id,
      teamId,
      attemptKey: _id,
      machineId: `machine-${_id}`,
      generation: 1,
      quote,
      phase: waiting ? 'open' : 'linked',
      session: {
        checkoutId: `checkout-${teamId}`,
        url: 'https://payments.example.test/session',
        stripeCustomerId,
        openedAt: cycle.periodStart,
        expiresAt: at(-39 * DAY),
      },
      cycle,
      confirmedAt: cycle.periodStart,
      paymentConfirmedAt: cycle.periodStart,
      ...(waiting
        ? {}
        : {
            renewal: {
              ...renewal,
              allocations: [allocation],
              binding: bindingOf(subscription),
              revision: 1,
              checkedAt: at(-1),
              pending: [],
            },
          }),
      checkedAt: NOW,
      createdAt: cycle.periodStart,
      ...more,
    }

    await cloudCheckouts().insertOne(sale)

    return { _id, teamId, cycle, session: sale.session! }
  }

  type Stopped = Awaited<ReturnType<typeof stopped>>

  /** A newer invoice paid outside the time it could apply. */
  function latest(
    { _id, teamId, cycle, session }: Stopped,
    stripe: Partial<NonNullable<ProviderCheckout['stripe']>> = {},
  ): ProviderCheckout {
    const next = {
      ...cycle,
      invoiceId: `late-${teamId}`,
      periodStart: cycle.periodEnd,
      periodEnd: at(20 * DAY),
    }

    return {
      ...session,
      state: 'complete',
      payment: 'paid',
      cycle: next,
      stripe: {
        ...next,
        orderId: _id,
        customerId: session.stripeCustomerId,
        quote,
        amountPaidMinor: 1,
        paidAt: at(-60_000),
        settlement: 'paid',
        subscriptionActive: false,
        ...stripe,
      },
      autumn: null,
    }
  }

  function panel(found: () => ProviderCheckout) {
    const called: string[] = []
    const ports = {
      find: async () => found(),
      notifyOperator: async (kind: string) => {
        called.push(kind)
      },
      unappliedReviewWaitMs: 1,
    } as unknown as SalePorts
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

      return {
        status: response.status,
        body: (await response.json()) as Record<string, unknown> & { error?: { code: string } },
      }
    }

    return { ports, called, post }
  }

  const bodyFor = ({ _id, teamId }: Stopped, action: string, how?: string, teamName = TEAM) => ({
    teamId,
    purchaseId: _id,
    action,
    ...(how ? { how } : {}),
    attemptKey: `attempt-${randomUUID()}`,
    teamName,
    reason: 'Settled with the customer',
  })
  const act = async (
    { post }: ReturnType<typeof panel>,
    body: ReturnType<typeof bodyFor>,
    between = async () => undefined as unknown,
  ) => {
    const preview = await post('/v1/billing/preview', body)

    expect(preview.status).toBe(200)
    await between()

    return post('/v1/billing/act', {
      ...body,
      fingerprint: preview.body.fingerprint,
      expiresAt: preview.body.expiresAt,
      ticket: 'fixture',
      response: {},
    })
  }
  const saleOf = async ({ _id }: Stopped) => (await cloudCheckouts().findOne({ _id }))!

  test('a late payment settled by hand does not stop the purchase again', async () => {
    const sale = await stopped({})
    const gestao = panel(() => latest(sale))
    const watch = async () =>
      watchRetainedPayment(await saleOf(sale), gestao.ports, NOW, 'payment_after_keep_until')

    await watch()
    expect(await saleOf(sale)).toMatchObject({
      paymentReview: 'payment_after_keep_until',
      renewal: { review: true },
    })
    const waiting = (await billingSummary(NOW)).waiting.find(
      ({ purchaseId }) => purchaseId === sale._id,
    )

    expect(waiting).toMatchObject({
      reason: 'payment_after_keep_until',
      actions: [
        { action: 'resolve_payment', how: 'settled' },
        { action: 'cancel', how: 'now' },
        { action: 'refund' },
      ],
    })
    const body = bodyFor(sale, 'resolve_payment', 'settled')

    expect(await act(gestao, body)).toMatchObject({ status: 200, body: { status: 'done' } })
    const settled = await saleOf(sale)

    expect(settled.paymentReview).toBeUndefined()
    expect(settled.renewal).toMatchObject({ review: false, status: 'retained' })
    await watch()
    await advanceCloudRenewal(
      sale._id,
      {
        graceMs: DAY,
        keepMs: DAY,
        read: async () => {
          const { cycle, stripe, autumn } = latest(sale, { settlement: 'refunded' })

          return { cycle: cycle!, stripe, autumn }
        },
      },
      NOW,
    )
    expect((await saleOf(sale)).paymentReview).toBeUndefined()
    expect((await saleOf(sale)).renewal).toMatchObject({ review: false, status: 'retained' })
    expect(await cloudHistory().countDocuments({ purchase: sale._id })).toBe(1)
  })

  test('a settled payment counts again if its subscription runs again', async () => {
    const sale = await stopped({ settledInvoices: [] })
    const gestao = panel(() => latest(sale, { subscriptionActive: true }))

    await cloudCheckouts().updateOne(
      { _id: sale._id },
      { $set: { settledInvoices: [latest(sale).stripe!.invoiceId] } },
    )
    await watchRetainedPayment(await saleOf(sale), gestao.ports, NOW, 'payment_after_keep_until')
    expect((await saleOf(sale)).paymentReview).toBe('payment_after_keep_until')
    expect(gestao.called).toEqual(['needs_person'])
  })

  test('a payment cannot be settled while its subscription still runs or is disputed', async () => {
    const sale = await stopped({ paymentReview: 'payment_after_keep_until' })

    for (const [stripe, code] of [
      [{ subscriptionActive: true }, 'subscription_active'],
      [{ settlement: 'disputed' }, 'payment_disputed'],
    ] as const) {
      const answer = await panel(() => latest(sale, stripe)).post(
        '/v1/billing/preview',
        bodyFor(sale, 'resolve_payment', 'settled'),
      )

      expect(answer).toMatchObject({ status: 409, body: { error: { code } } })
    }
    expect((await saleOf(sale)).paymentReview).toBe('payment_after_keep_until')
  })

  test('a renewal that already waited for a person keeps waiting', async () => {
    const sale = await stopped({})
    const gestao = panel(() => latest(sale))

    await cloudCheckouts().updateOne({ _id: sale._id }, { $set: { 'renewal.review': true } })
    await watchRetainedPayment(await saleOf(sale), gestao.ports, NOW, 'payment_after_keep_until')
    expect((await act(gestao, bodyFor(sale, 'resolve_payment', 'settled'))).status).toBe(200)
    expect(await saleOf(sale)).toMatchObject({ renewal: { review: true } })
  })

  test('a payment read again calls a person again if it still does not apply', async () => {
    const sale = await stopped({}, { status: 'suspended' })
    const gestao = panel(() => latest(sale, { subscriptionActive: true }))
    const watch = async (now: Date) =>
      watchRetainedPayment(await saleOf(sale), gestao.ports, now, 'payment_after_keep_until')

    await watch(NOW)
    await watch(at(10))
    expect((await saleOf(sale)).paymentReview).toBe('suspended_payment_unapplied')
    expect((await act(gestao, bodyFor(sale, 'resolve_payment', 'recheck'))).status).toBe(200)
    expect((await saleOf(sale)).paymentReview).toBeUndefined()
    await watch(at(20))
    await watch(at(30))
    expect((await saleOf(sale)).paymentReview).toBe('suspended_payment_unapplied')
    expect(gestao.called).toEqual(['needs_person', 'needs_person'])
  })

  const partial = { manualReview: 'partial_delivery', review: 'partial_delivery' }

  test('a stopped delivery goes on', async () => {
    const sale = await stopped(partial, { waiting: true })
    const gestao = panel(() => latest(sale, { subscriptionActive: true }))

    expect((await act(gestao, bodyFor(sale, 'resolve_handoff', 'resume_delivery'))).status).toBe(
      200,
    )
    expect((await saleOf(sale)).manualReview).toBeUndefined()
    const unit = await stockOrders().findOne({ _id: `${sale._id}-2` })

    expect(unit?.status).toBe('reserved')
    expect(unit?.deliveryPaused).toBeUndefined()
  })

  test('closing what waits returns only the computers never delivered', async () => {
    const sale = await stopped(partial, { waiting: true })

    expect(
      (
        await act(
          panel(() => latest(sale)),
          bodyFor(sale, 'resolve_handoff', 'close_waiting'),
        )
      ).status,
    ).toBe(200)
    const closed = await saleOf(sale)

    expect(closed.phase).toBe('linked')
    expect(closed.manualReview).toBeUndefined()
    expect(closed.units).toHaveLength(1)
    expect(await stockOrders().findOne({ _id: `${sale._id}-2` })).toBeNull()
    expect(
      (await stockMachines().findOne({ _id: `machine-${sale._id}-2` }))?.orderId,
    ).toBeUndefined()
    expect((await stockMachines().findOne({ _id: `machine-${sale._id}` }))?.orderId).toBe(sale._id)
  })

  test.each(['first', 'second'] as const)(
    'with the %s computer never delivered, the other renews and the difference stays listed',
    async (undelivered) => {
      const sale = await stopped(partial, { waiting: true })
      const two = { ...quote, units: 2, amountMinor: 2 }

      await cloudCheckouts().updateOne({ _id: sale._id }, { $set: { quote: two } })
      await stockOrders().updateMany({ purchaseId: sale._id }, { $set: { quote: two } })
      if (undelivered === 'first') {
        await stockOrders().updateOne(
          { _id: sale._id },
          {
            $set: { status: 'reserved', deliveryPaused: true },
            $unset: { deviceId: '', linkedAt: '' },
          },
        )
        await stockOrders().updateOne(
          { _id: `${sale._id}-2` },
          {
            $set: { status: 'linked', deviceId: `device-${sale.teamId}`, linkedAt: NOW },
            $unset: { deliveryPaused: '' },
          },
        )
      }
      const gestao = panel(() => latest(sale, { subscriptionActive: true, quote: two }))
      const body = bodyFor(sale, 'resolve_handoff', 'close_waiting')

      expect((await gestao.post('/v1/billing/preview', body)).body.computers).toEqual({
        paidUnits: 2,
        keptUnits: 1,
        subscriptionContinues: true,
      })
      expect((await act(gestao, body)).status).toBe(200)
      const { cycle, stripe } = latest(sale, {
        subscriptionActive: true,
        quote: two,
        amountPaidMinor: 2,
        paidAt: new Date(sale.cycle.periodEnd.getTime() + 1_000),
      })
      const read = async () => ({
        cycle: cycle!,
        stripe,
        autumn: {
          ...cycle!,
          customerId: sale.teamId,
          planId: quote.planId,
          version: 1,
          granted: true,
        },
      })

      await advanceCloudRenewal(sale._id, { graceMs: DAY, keepMs: DAY, read }, NOW)
      expect((await saleOf(sale)).renewal).toMatchObject({
        status: 'active',
        cycle: { invoiceId: cycle!.invoiceId },
      })
      expect(await customerSubscription(sale.teamId, DAY, NOW)).toMatchObject({ status: 'active' })
      const listed = async () =>
        (await billingSummary(NOW)).waiting.find(({ purchaseId }) => purchaseId === sale._id)

      expect(await listed()).toMatchObject({
        reason: 'paying_for_undelivered',
        actions: [{ action: 'change_plan' }, { action: 'cancel' }, { action: 'refund' }],
      })
      await cloudCheckouts().updateOne({ _id: sale._id }, { $set: { 'quote.units': 1 } })
      expect(await listed()).toBeUndefined()
    },
  )

  test('a deleted team can have its waiting closed, never resumed', async () => {
    const sale = await stopped(partial, { waiting: true })
    const gestao = panel(() => latest(sale, { subscriptionActive: true }))

    await teams().updateOne({ _id: new ObjectId(sale.teamId) }, { $set: { deletedAt: NOW } })
    expect(
      await gestao.post(
        '/v1/billing/preview',
        bodyFor(sale, 'resolve_handoff', 'resume_delivery', sale.teamId),
      ),
    ).toMatchObject({ status: 409, body: { error: { code: 'team_deleted' } } })
    expect(
      (await act(gestao, bodyFor(sale, 'resolve_handoff', 'close_waiting', sale.teamId))).status,
    ).toBe(200)
  })

  test('a held refund is tried again, except while it is disputed', async () => {
    const sale = await stopped({ refundRequestedAt: NOW, review: 'refund_incomplete' })
    let settlement: 'refunded' | 'disputed' = 'disputed'
    const gestao = panel(() => latest(sale, { settlement }))

    await cloudRefundRequests().insertOne({
      _id: sale._id,
      paidAt: NOW,
      requestedAt: NOW,
      hold: 'refund_incomplete',
    })
    expect(await gestao.post('/v1/billing/preview', bodyFor(sale, 'retry_refund'))).toMatchObject({
      status: 409,
      body: { error: { code: 'payment_disputed' } },
    })
    settlement = 'refunded'
    expect((await act(gestao, bodyFor(sale, 'retry_refund'))).status).toBe(200)
    expect((await cloudRefundRequests().findOne({ _id: sale._id }))?.hold).toBeUndefined()
    expect((await saleOf(sale)).review).toBe('refund_requested')
  })

  test('a refund the bank sent back waits for a person until it is settled', async () => {
    const sale = await stopped({ refundedAt: NOW })
    const gestao = panel(() => latest(sale))
    const back = { id: 'a'.repeat(64), paymentId: 'b'.repeat(64), amountMinor: 7, currency: 'xxx' }
    let answers = false
    const ports: SalePorts = {
      ...gestao.ports,
      environment: 'test',
      verify: {
        stripe: () => ({ id: `event-${sale._id}`, environment: 'test', orderId: sale._id }),
        autumn: () => null,
      },
      failedRefunds: async () => {
        if (!answers) throw new Error('down')

        return [back]
      },
    }
    const event = () => receiveSaleEvent('stripe', '', '', ports, NOW)
    const shown = async () =>
      (await billingSummary(NOW)).waiting.find(({ purchaseId }) => purchaseId === sale._id)

    // Without an answer the event is not accepted, so it comes again.
    expect(
      await event().then(
        () => 'accepted',
        () => 'refused',
      ),
    ).toBe('refused')
    answers = true
    await event()
    await event()
    expect((await saleOf(sale)).failedRefunds).toEqual([back])
    expect(gestao.called).toEqual(['needs_person'])
    expect(await shown()).toMatchObject({
      reason: 'refund_failed',
      actions: [{ action: 'refund' }, { action: 'resolve_refund' }],
    })
    expect(
      (await gestao.post('/v1/billing/preview', bodyFor(sale, 'resolve_refund'))).body,
    ).toMatchObject({
      effect: 'refund_recorded_as_returned_by_hand',
      payment: { amountMinor: 7, currency: 'xxx' },
    })
    const another = { ...back, id: 'c'.repeat(64) }
    const changed = await act(gestao, bodyFor(sale, 'resolve_refund'), () =>
      cloudCheckouts().updateOne({ _id: sale._id }, { $push: { failedRefunds: another } }),
    )

    expect(changed).toMatchObject({ status: 409, body: { error: { code: 'changed' } } })
    expect((await saleOf(sale)).failedRefunds).toHaveLength(2)
    expect((await act(gestao, bodyFor(sale, 'resolve_refund'))).status).toBe(200)
    await event()
    expect((await saleOf(sale)).failedRefunds).toBeUndefined()
    expect(await shown()).toBeUndefined()
  })

  /** A delivered purchase with one payment of 10, returned in full and sent back by the bank. */
  async function sentBack() {
    const sale = await stopped({})
    const paymentId = 'b'.repeat(64)
    const back = { id: 'a'.repeat(64), paymentId, amountMinor: 10, currency: 'xxx' }
    const gestao = panel(() => latest(sale))
    const provider = { refunded: 0, failed: [back], down: false }

    Object.assign(gestao.ports, {
      failedRefunds: async () => {
        if (provider.down) throw new Error('down')

        return provider.failed
      },
      payment: async () => ({
        id: paymentId,
        date: NOW,
        description: 'Fixture',
        amountMinor: 10,
        currency: 'xxx',
        methodKind: 'card',
        status: 'paid',
        ...(provider.refunded ? { refundedMinor: provider.refunded } : {}),
      }),
      refundPayment: async (_order: string, _payment: string, amountMinor: number) => {
        provider.refunded += amountMinor

        return { status: 'applied' }
      },
    } satisfies Partial<SalePorts>)
    const refund = (amountMinor: number) => ({
      ...bodyFor(sale, 'refund'),
      paymentId,
      amountMinor,
    })
    const waiting = async () =>
      (await billingSummary(NOW)).waiting.find(({ purchaseId }) => purchaseId === sale._id)

    return { sale, gestao, provider, refund, waiting }
  }

  test('a refund made again settles what the bank sent back, and only what is missing stays', async () => {
    const { sale, gestao, provider, refund, waiting } = await sentBack()

    // No notice came yet: the refund itself finds what was sent back.
    expect((await act(gestao, refund(4))).status).toBe(200)
    expect(await waiting()).toMatchObject({ amount: { minor: 6, currency: 'xxx' } })
    expect((await act(gestao, refund(6))).status).toBe(200)
    expect(provider.refunded).toBe(10)
    expect(await waiting()).toBeUndefined()
    await gestao.post('/v1/billing/preview', refund(1))
    expect((await saleOf(sale)).failedRefunds).toBeUndefined()
  })

  test('money returned by hand is never returned again by the provider', async () => {
    const { gestao, provider, refund, sale, waiting } = await sentBack()

    expect((await act(gestao, refund(4))).status).toBe(200)
    expect((await act(gestao, bodyFor(sale, 'resolve_refund'))).status).toBe(200)
    expect(await waiting()).toBeUndefined()
    expect(await gestao.post('/v1/billing/preview', refund(1))).toMatchObject({
      status: 409,
      body: { error: { code: 'amount_too_high' } },
    })
    expect(provider.refunded).toBe(4)
  })

  test('without knowing what the bank sent back, no money goes back and nothing is settled', async () => {
    const { sale, gestao, provider, refund } = await sentBack()

    await gestao.post('/v1/billing/preview', refund(1))
    provider.down = true
    for (const body of [refund(1), bodyFor(sale, 'resolve_refund')])
      expect(await gestao.post('/v1/billing/preview', body)).toMatchObject({
        status: 503,
        body: { error: { code: 'provider_unavailable' } },
      })
  })

  test('a purchase whose refund the bank refused is asked once and closed by a person', async () => {
    const sale = await stopped(
      { phase: 'open', refundRequestedAt: NOW, review: 'refund_requested' },
      { waiting: true },
    )
    let running = true
    let asked = 0
    const invoiceId = latest(sale).stripe!.invoiceId
    const gestao = panel(() => latest(sale, { subscriptionActive: running }))
    const ports: SalePorts = {
      ...gestao.ports,
      refund: async () => {
        asked += 1

        return 'refused'
      },
    }

    Object.assign(gestao.ports, {
      failedRefunds: async () => [
        { id: 'd'.repeat(64), paymentId: 'e'.repeat(64), amountMinor: 1, currency: 'xxx' },
      ],
    } satisfies Partial<SalePorts>)
    ports.failedRefunds = gestao.ports.failedRefunds
    await stockOrders().updateMany(
      { purchaseId: sale._id },
      { $set: { status: 'reserved', refundRequested: true } },
    )
    await cloudRefundRequests().insertOne({
      _id: sale._id,
      invoiceId,
      paidAt: NOW,
      requestedAt: NOW,
    })
    for (let pass = 0; pass < 2; pass += 1)
      expect(await processRefundRequest(sale._id, ports, NOW)).toBe('requested')
    expect(asked).toBe(1)
    expect(gestao.called).toEqual(['needs_person'])
    expect(
      (await billingSummary(NOW)).waiting.find(({ purchaseId }) => purchaseId === sale._id),
    ).toMatchObject({ reason: 'refund_failed', actions: [{ action: 'resolve_refund' }] })
    expect(await gestao.post('/v1/billing/preview', bodyFor(sale, 'resolve_refund'))).toMatchObject(
      { status: 409, body: { error: { code: 'subscription_active' } } },
    )
    running = false
    expect((await act(gestao, bodyFor(sale, 'resolve_refund'))).status).toBe(200)
    expect(await saleOf(sale)).toMatchObject({ phase: 'released', refundedAt: expect.any(Date) })
    expect(await cloudRefundRequests().findOne({ _id: sale._id })).toBeNull()
    expect(await stockOrders().countDocuments({ purchaseId: sale._id })).toBe(0)
    // Its notice comes only now: a person already settled it.
    await noteFailedRefunds(sale._id, ports, NOW)
    expect((await saleOf(sale)).failedRefunds).toBeUndefined()
  })

  test('the same answer repeats, and a purchase that changed is refused whole', async () => {
    const sale = await stopped({ paymentReview: 'payment_after_keep_until' })
    const gestao = panel(() => latest(sale))
    const body = bodyFor(sale, 'resolve_payment', 'settled')

    expect(
      await act(gestao, body, () =>
        cloudCheckouts().updateOne(
          { _id: sale._id },
          { $set: { paymentReview: 'payment_after_reclaim' } },
        ),
      ),
    ).toMatchObject({ status: 409, body: { error: { code: 'changed' } } })
    expect(await cloudBillingActions().countDocuments({ purchaseId: sale._id })).toBe(0)
    const shown = await gestao.post('/v1/billing/preview', body)
    const confirmed = {
      ...body,
      fingerprint: shown.body.fingerprint,
      expiresAt: shown.body.expiresAt,
      ticket: 'fixture',
      response: {},
    }
    const answers = await Promise.all([
      gestao.post('/v1/billing/act', confirmed),
      gestao.post('/v1/billing/act', confirmed),
    ])

    expect(answers.some(({ status }) => status === 200)).toBe(true)
    expect((await gestao.post('/v1/billing/act', confirmed)).status).toBe(200)
    expect(await cloudBillingActions().countDocuments({ purchaseId: sale._id })).toBe(1)
    expect(await cloudHistory().countDocuments({ purchase: sale._id })).toBe(1)
  })
})
