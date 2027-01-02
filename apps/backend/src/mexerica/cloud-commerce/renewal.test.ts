import { describe, expect, test } from 'bun:test'

import { reconcileCloudSubscription, startCloudSubscription } from './renewal'

import type { CloudSubscription, RenewalSnapshot } from './renewal'
import type { StockOrder } from '../cloud-stock/store'

const hour = 3_600_000
const at = (month: number, hours = 0) => new Date(Date.UTC(2024, month, 1, hours))
const quote = {
  offerId: 'box',
  version: 1,
  billingCountry: 'ZZ',
  currency: 'xxx',
  amountMinor: 1,
  interval: 'month' as const,
  planId: 'plan',
  priceId: 'price',
}
const order: StockOrder = {
  _id: 'purchase',
  attemptKey: 'attempt',
  machineId: 'machine',
  generation: 3,
  teamId: 'team',
  userId: 'owner',
  deviceId: 'device',
  quote,
  status: 'linked',
  createdAt: at(0, -2),
  expiresAt: at(0, -1),
  linkedAt: at(0),
}
const sale = {
  _id: order._id,
  teamId: order.teamId,
  machineId: order.machineId,
  generation: order.generation,
  quote,
  phase: 'linked' as const,
  session: { stripeCustomerId: 'customer' },
  cycle: { subscriptionId: 'sub', invoiceId: 'first', periodStart: at(0), periodEnd: at(1) },
  confirmedAt: at(0),
}

function start(graceMs = 2 * hour) {
  const initial = startCloudSubscription(order, sale, graceMs)

  if (!initial) throw new Error('Missing initial period')

  return initial
}

function renewal(month = 1) {
  const cycle = {
    subscriptionId: sale.cycle.subscriptionId,
    invoiceId: month === 0 ? sale.cycle.invoiceId : `invoice-${String(month)}`,
    periodStart: at(month),
    periodEnd: at(month + 1),
  }

  return {
    cycle,
    stripe: {
      ...cycle,
      orderId: order._id,
      customerId: sale.session.stripeCustomerId,
      quote,
      amountPaidMinor: quote.amountMinor,
      paidAt: at(month),
      settlement: 'paid' as const,
      subscriptionActive: true,
    },
    autumn: {
      ...cycle,
      customerId: order.teamId,
      planId: quote.planId,
      version: quote.version,
      granted: true,
    },
  }
}

function apply(current: CloudSubscription, observation: RenewalSnapshot | null, now: Date) {
  const result = reconcileCloudSubscription(current, order, observation, now, 2 * hour)

  if (!result) throw new Error('Unrecognized allocation')

  return result
}

describe('first paid period', () => {
  test('only a confirmed checkout linked to the same allocation starts a subscription', () => {
    expect(start().status).toBe('active')
    for (const change of [
      { _id: 'other' },
      { teamId: 'other' },
      { generation: 4 },
      { machineId: 'other' },
      { quote: { ...quote, version: 2 } },
      { cycle: undefined },
      { session: undefined },
      { confirmedAt: undefined },
      { confirmedAt: at(1) },
      { phase: 'open' as const },
    ]) {
      expect(startCloudSubscription(order, { ...sale, ...change }, hour)).toBeNull()
    }
    expect(startCloudSubscription({ ...order, status: 'reserved' }, sale, hour)).toBeNull()
    expect(startCloudSubscription({ ...order, deviceId: undefined }, sale, hour)).toBeNull()
  })

  test('grace is configurable and pinned to the paid end, never to the retry time', () => {
    for (const invalid of [-1, Number.NaN, Number.POSITIVE_INFINITY])
      expect(() => start(invalid)).toThrow(RangeError)

    expect(apply(start(0), null, at(1)).actions).toEqual(['suspend'])
    expect(apply(start(hour), null, at(1, 1)).actions).toEqual(['suspend'])
    expect(apply(start(), null, at(1, 1)).actions).toEqual(['notify_due'])
  })
})

describe('recurring periods', () => {
  test('one contiguous invoice extends once, independent of the initial checkout deadline', () => {
    const initial = start()
    const next = renewal()
    const first = apply(initial, next, at(1))

    expect(first.subscription.cycle).toEqual(next.cycle)
    expect(first.subscription.graceUntil).toEqual(at(2, 2))
    expect(first.subscription.status).toBe('active')
    expect(initial.cycle).toEqual(sale.cycle)
    expect(apply(first.subscription, next, at(1, 1))).toEqual(first)
    expect(apply(first.subscription, renewal(0), at(1, 1))).toEqual(first)
    expect(apply(first.subscription, renewal(2), at(2)).subscription.cycle.periodEnd).toEqual(at(3))
  })

  test('an outage or one-sided failure does not cut short paid use or restart grace', () => {
    const next = renewal()
    const failed = { ...next, stripe: { ...next.stripe, settlement: 'failed' as const } }
    const initial = start()

    expect(apply(initial, failed, at(1, -1))).toEqual({ subscription: initial, actions: [] })
    const due = apply(initial, null, at(1))

    expect(due.actions).toEqual(['notify_due'])
    expect(apply(due.subscription, failed, at(1, 1)).actions).toEqual([])
    const stopped = apply(due.subscription, { ...next, autumn: null }, at(1, 2))

    expect(stopped.actions).toEqual(['suspend'])
    expect(apply(stopped.subscription, null, at(1, 2)).actions).toEqual([])
    expect(apply(stopped.subscription, null, at(1, -1)).subscription.status).toBe('suspended')
    const recovered = apply(stopped.subscription, next, at(1, 3))

    expect(recovered.actions).toEqual(['resume'])
    expect(recovered.subscription.status).toBe('active')
    expect(recovered.subscription.allocation).toEqual(initial.allocation)
    expect(apply(recovered.subscription, next, at(1, 3)).actions).toEqual([])
  })

  test('a renewal still being charged is not late, and only for a few hours', () => {
    const long = (current: CloudSubscription, seen: RenewalSnapshot | null, now: Date) =>
      reconcileCloudSubscription(current, order, seen, now, 48 * hour)!
    const initial = start(48 * hour)
    const next = renewal()
    const charging = {
      ...next,
      stripe: { ...next.stripe, settlement: 'pending' as const, amountPaidMinor: 0 },
      autumn: { ...next.autumn, granted: false },
    }

    for (const seen of [renewal(0), charging])
      expect(long(initial, seen, at(1, 1))).toEqual({ subscription: initial, actions: [] })
    expect(long(initial, next, at(1, 2)).subscription.cycle).toEqual(next.cycle)
    expect(long(initial, charging, at(1, 3)).actions).toEqual(['notify_due'])
    const failed = { ...charging, stripe: { ...charging.stripe, settlement: 'failed' as const } }

    expect(long(initial, failed, at(1, 1)).actions).toEqual(['notify_due'])
    for (const change of [
      { subscriptionActive: false },
      { cancelAt: at(2) },
      { customerId: 'other' },
      { orderId: 'other' },
    ])
      expect(
        long(initial, { ...charging, stripe: { ...charging.stripe, ...change } }, at(1, 1)).actions,
      ).toEqual(['notify_due'])
  })

  test('a changed team, owner, device, install, machine or quote cannot resume a suspended order', () => {
    const stopped = apply(start(), null, at(1, 2)).subscription

    for (const change of [
      { _id: 'other' },
      { teamId: 'other' },
      { userId: 'other' },
      { machineId: 'other' },
      { generation: 4 },
      { deviceId: 'other' },
      { quote: { ...quote, currency: 'yyy' } },
      { status: 'reserved' as const },
    ]) {
      expect(
        reconcileCloudSubscription(stopped, { ...order, ...change }, renewal(), at(1, 3), hour),
      ).toBeNull()
    }
  })

  test('no renewal from future, stale, noncontiguous, unpaid or uncorrelated records', () => {
    const next = renewal()
    const wrong = renewal()

    wrong.cycle.subscriptionId = 'other'
    wrong.stripe.subscriptionId = 'other'
    wrong.autumn.subscriptionId = 'other'
    const reused = renewal()

    reused.cycle.invoiceId = sale.cycle.invoiceId
    reused.stripe.invoiceId = sale.cycle.invoiceId
    const stopped = apply(start(), null, at(1, 2)).subscription
    const cases: RenewalSnapshot[] = [
      wrong,
      reused,
      renewal(2),
      renewal(0),
      { ...next, stripe: null },
      { ...next, stripe: { ...next.stripe, customerId: 'another' } },
      { ...next, stripe: { ...next.stripe, paidAt: at(2) } },
      { ...next, stripe: { ...next.stripe, amountPaidMinor: 0 } },
      { ...next, stripe: { ...next.stripe, quote: { ...quote, priceId: 'different' } } },
      { ...next, stripe: { ...next.stripe, subscriptionActive: false } },
      { ...next, autumn: { ...next.autumn, granted: false } },
      { ...next, autumn: { ...next.autumn, version: 2 } },
      { ...next, autumn: { ...next.autumn, periodEnd: at(3) } },
    ]

    for (const observation of cases)
      expect(apply(stopped, observation, at(1, 3))).toEqual({ subscription: stopped, actions: [] })
    expect(apply(stopped, next, at(2)).subscription).toEqual(stopped)
    expect(apply(start(), next, at(1, -1)).subscription).toEqual(start())
  })

  test('both sources must agree to end service; retention never reopens on a late payment', () => {
    const first = renewal(0)
    const stripe = { ...first.stripe, cancelAt: at(1) }
    const autumn = { ...first.autumn, cancelAt: at(1) }

    expect(apply(start(), { ...first, stripe }, at(0)).actions).toEqual([])
    expect(apply(start(), { ...first, autumn }, at(0)).actions).toEqual([])
    const ending = apply(start(), { ...first, stripe, autumn }, at(0))

    expect(ending.actions).toEqual(['notify_ending'])
    expect(apply(ending.subscription, null, at(1, -1)).subscription.status).toBe('ending')
    const retained = apply(ending.subscription, renewal(), at(1))

    expect(retained.actions).toEqual(['retain'])
    expect(retained.subscription.status).toBe('retained')
    expect(apply(retained.subscription, renewal(), at(1, 1)).actions).toEqual([])
  })

  test('financial review is sticky, even if the invoice reappears as paid', () => {
    const first = renewal(0)

    for (const settlement of ['refunded', 'disputed', 'review'] as const) {
      const issue = { ...first, stripe: { ...first.stripe, settlement }, autumn: null }
      const flagged = apply(start(), issue, at(0))

      expect(flagged.actions).toEqual(['review'])
      expect(flagged.subscription.cycle).toEqual(sale.cycle)
      expect(apply(flagged.subscription, issue, at(0)).actions).toEqual([])
      expect(apply(flagged.subscription, renewal(), at(1, 2)).actions).toEqual(['suspend'])
    }
  })
})
