import { isDeepStrictEqual } from 'node:util'

import { matchesOrder, matchesPlan, settledInvoice } from './reading'
import { purchaseIdOf, sameQuote } from '../cloud-stock/commerce'

import type { StockOrder } from '../cloud-stock/store'
import type { BillingCycle, CloudBillingSnapshot } from './reading'

type Sale = Pick<StockOrder, '_id' | 'teamId' | 'machineId' | 'generation' | 'quote'> & {
  phase: string
  session?: { stripeCustomerId: string }
  confirmedAt?: Date
  cycle?: BillingCycle
}

export type CloudAllocation = Pick<
  StockOrder,
  '_id' | 'teamId' | 'userId' | 'machineId' | 'generation' | 'quote'
> & {
  deviceId: string
}

export type CloudSubscription = {
  allocation: CloudAllocation
  /** All machines held by this purchase; the primary allocation remains for legacy callers. */
  allocations?: CloudAllocation[]
  stripeCustomerId: string
  cycle: BillingCycle
  graceUntil: Date
  keepUntil?: Date
  status: 'active' | 'grace' | 'suspended' | 'ending' | 'retained'
  review: boolean
}

export type RenewalSnapshot = {
  cycle: BillingCycle
  stripe: (NonNullable<CloudBillingSnapshot['stripe']> & { cancelAt?: Date }) | null
  autumn: (NonNullable<CloudBillingSnapshot['autumn']> & { cancelAt?: Date }) | null
}

function graceDeadline(cycle: BillingCycle, graceMs: number) {
  const end = new Date(cycle.periodEnd.getTime() + graceMs)

  if (!Number.isSafeInteger(graceMs) || graceMs < 0 || !Number.isFinite(end.getTime()))
    throw new RangeError('Invalid grace period')

  return end
}

export function cloudAllocation(order: StockOrder): CloudAllocation | null {
  const { _id, teamId, userId, machineId, generation, quote, deviceId } = order

  if (order.status !== 'linked' || !deviceId?.trim()) return null

  return { _id, teamId, userId, machineId, generation, quote, deviceId }
}

export function startCloudSubscription(
  order: StockOrder,
  sale: Sale,
  graceMs: number,
): CloudSubscription | null {
  const linked = cloudAllocation(order)
  const { cycle, session, confirmedAt } = sale

  if (
    !linked ||
    sale.phase !== 'linked' ||
    !confirmedAt ||
    !cycle?.invoiceId.trim() ||
    !cycle.subscriptionId.trim() ||
    !session?.stripeCustomerId.trim() ||
    !(cycle.periodStart <= confirmedAt && confirmedAt < cycle.periodEnd)
  )
    return null
  if (
    sale._id !== order._id ||
    sale.teamId !== order.teamId ||
    sale.machineId !== order.machineId ||
    sale.generation !== order.generation ||
    !sameQuote(sale.quote, order.quote)
  )
    return null

  return {
    allocation: structuredClone(linked),
    allocations: [structuredClone(linked)],
    stripeCustomerId: session.stripeCustomerId,
    cycle: structuredClone(cycle),
    graceUntil: graceDeadline(cycle, graceMs),
    status: 'active',
    review: false,
  }
}

function advanceCycle(
  current: CloudSubscription,
  order: StockOrder,
  snapshot: RenewalSnapshot,
  now: Date,
  graceMs: number,
): CloudSubscription {
  const { cycle, stripe, autumn } = snapshot
  const resumeWindowOpen =
    current.status === 'retained' &&
    Boolean(current.keepUntil && stripe?.paidAt && stripe.paidAt < current.keepUntil)
  const link = {
    ...cycle,
    orderId: purchaseIdOf(order),
    teamId: order.teamId,
    generation: order.generation,
    stripeCustomerId: current.stripeCustomerId,
  }

  if (
    !stripe ||
    (cycle.subscriptionId !== current.cycle.subscriptionId && !resumeWindowOpen) ||
    !matchesOrder(order, link, stripe)
  )
    return current

  const same = isDeepStrictEqual(current.cycle, cycle)
  const next =
    cycle.invoiceId !== current.cycle.invoiceId &&
    (resumeWindowOpen || cycle.periodStart.getTime() === current.cycle.periodEnd.getTime())

  if (!same && !next) return current
  if (['disputed', 'refunded', 'review'].includes(stripe.settlement))
    return { ...current, review: true }
  if (!autumn || !matchesPlan(order, link, autumn)) return current

  const ending =
    stripe.cancelAt?.getTime() === cycle.periodEnd.getTime() &&
    autumn.cancelAt?.getTime() === cycle.periodEnd.getTime()

  if (same) return ending ? scheduleEnd(current) : current
  if (
    current.status === 'ending' ||
    (current.status === 'retained' && !resumeWindowOpen) ||
    !settledInvoice(stripe, now) ||
    !autumn.granted ||
    !(cycle.periodStart <= now && now < cycle.periodEnd)
  )
    return current

  const resumable = { ...current }

  delete resumable.keepUntil

  return {
    ...resumable,
    cycle: structuredClone(cycle),
    graceUntil: graceDeadline(cycle, graceMs),
    status: ending ? 'ending' : 'active',
  }
}

function scheduleEnd(current: CloudSubscription): CloudSubscription {
  if (current.status === 'ending') return current

  return { ...current, status: current.status === 'active' ? 'ending' : 'retained' }
}

/** The provider charges a renewal up to an hour after the period ends: until then nothing is late. */
export const SETTLING_MS = 3 * 60 * 60_000

function settling(
  { status, cycle, graceUntil, stripeCustomerId }: CloudSubscription,
  order: StockOrder,
  snapshot: RenewalSnapshot | null,
  now: Date,
) {
  const stripe = snapshot?.stripe
  const expected =
    stripe?.settlement === 'pending' ||
    (stripe?.settlement === 'paid' && stripe.invoiceId === cycle.invoiceId)

  return (
    status === 'active' &&
    expected &&
    stripe.subscriptionActive &&
    !stripe.cancelAt &&
    stripe.orderId === purchaseIdOf(order) &&
    stripe.customerId === stripeCustomerId &&
    stripe.subscriptionId === cycle.subscriptionId &&
    now < graceUntil &&
    now.getTime() < cycle.periodEnd.getTime() + SETTLING_MS
  )
}

function atDeadline(checked: CloudSubscription, now: Date): CloudSubscription {
  if (now < checked.cycle.periodEnd || checked.status === 'retained') return checked
  if (checked.status === 'ending') return { ...checked, status: 'retained' }
  if (checked.status === 'suspended') return checked
  const status = now < checked.graceUntil ? 'grace' : 'suspended'

  return checked.status === status ? checked : { ...checked, status }
}

/** Ended for good by the provider, with no newer invoice paid: there is nothing left to retry. */
function endedForGood(current: CloudSubscription, order: StockOrder, { stripe }: RenewalSnapshot) {
  return (
    current.status === 'suspended' &&
    stripe?.subscriptionActive === false &&
    (stripe.settlement === 'failed' || stripe.invoiceId === current.cycle.invoiceId) &&
    stripe.orderId === purchaseIdOf(order) &&
    stripe.customerId === current.stripeCustomerId &&
    stripe.subscriptionId === current.cycle.subscriptionId
  )
}

export type RenewalAction =
  'notify_due' | 'notify_ending' | 'suspend' | 'resume' | 'retain' | 'review'

export function reconcileCloudSubscription(
  current: CloudSubscription,
  order: StockOrder,
  snapshot: RenewalSnapshot | null,
  now: Date,
  graceMs: number,
): { subscription: CloudSubscription; actions: RenewalAction[] } | null {
  if (
    !Number.isFinite(now.getTime()) ||
    !isDeepStrictEqual(cloudAllocation(order), current.allocation)
  )
    return null
  const checked =
    snapshot && !current.review ? advanceCycle(current, order, snapshot, now, graceMs) : current
  const due =
    !checked.review && settling(checked, order, snapshot, now) ? checked : atDeadline(checked, now)
  const subscription: CloudSubscription =
    snapshot && !due.review && endedForGood(due, order, snapshot)
      ? { ...due, status: 'retained' }
      : due
  const actions: RenewalAction[] = []

  if (subscription.review && !current.review) actions.push('review')
  if (current.status !== subscription.status) {
    if (subscription.status === 'grace') actions.push('notify_due')
    if (subscription.status === 'suspended') actions.push('suspend')
    if (subscription.status === 'retained') actions.push('retain')
    if (subscription.status === 'ending') actions.push('notify_ending')
    if (
      ['suspended', 'retained'].includes(current.status) &&
      subscription.cycle.invoiceId !== current.cycle.invoiceId
    )
      actions.push('resume')
  }

  return { subscription, actions }
}
