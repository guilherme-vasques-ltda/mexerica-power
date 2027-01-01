import { ObjectId } from 'mongodb'

import { users, teams } from '@/lib/identity/shared'

import { paysForMore, waitingFor } from '../cloud-commerce/billing-waiting'
import { cloudBillingActions, cloudCheckouts } from '../cloud-checkout/store'
import { ACTION_UNANSWERED_MS } from '../cloud-checkout/timing'
import { stockOrders } from '../cloud-stock/store'
import { purchaseIdOf } from '../cloud-stock/orders'

import { purchaseIdsFor } from './billing-search'
import { maskEmail, maskName } from './masking'

import type { CheckoutRecord } from '../cloud-checkout/store'
import type { StockOrder } from '../cloud-stock/store'

export type BillingState =
  | 'active'
  | 'grace'
  | 'suspended'
  | 'ending'
  | 'retained'
  | 'pending'
  | 'refund_requested'
  | 'refunded'
  | 'released'
  | 'ended'
  | 'needs_support'

export const BILLING_STATES: BillingState[] = [
  'active',
  'grace',
  'suspended',
  'ending',
  'retained',
  'pending',
  'refund_requested',
  'refunded',
  'released',
  'ended',
  'needs_support',
]

/** Money came in that matches no open purchase: nothing else on the sale says it was paid. */
const UNMATCHED_PAYMENTS = ['paid_after_release', 'provider_mismatch']

const unmatchedPayment = (sale: CheckoutRecord) => UNMATCHED_PAYMENTS.includes(sale.review ?? '')

/** Anyone who paid, whether or not the plan was granted or delivered. */
export const hasPlan = (sale: CheckoutRecord) =>
  Boolean(
    sale.confirmedAt ||
    sale.renewal ||
    sale.paymentConfirmedAt ||
    sale.refundRequestedAt ||
    unmatchedPayment(sale),
  )

const HELD_REFUNDS = ['refund_disputed', 'refund_incomplete', 'refund_failed']

/** These reviews clear by themselves; any other waits for a person. */
const PASSING_REVIEWS = ['payment_not_confirmed', 'session_unconfirmed', 'refunded']

const needsPerson = (sale: CheckoutRecord) =>
  Boolean(
    sale.manualReview ||
    sale.paymentReview ||
    unmatchedPayment(sale) ||
    (sale.renewal?.review && sale.phase !== 'closed') ||
    (sale.phase === 'open' && sale.review && !PASSING_REVIEWS.includes(sale.review)) ||
    HELD_REFUNDS.includes(sale.review ?? '') ||
    sale.failedRefunds?.length,
  )

export function billingState(sale: CheckoutRecord): BillingState {
  if (sale.failedRefunds?.length) return 'needs_support'
  if (sale.refundedAt) return 'refunded'
  if (sale.refundRequestedAt && !HELD_REFUNDS.includes(sale.review ?? '')) return 'refund_requested'
  if (needsPerson(sale)) return 'needs_support'
  if (sale.phase === 'closed' || sale.subscriptionEndedAt) return 'ended'
  if (sale.renewal) return sale.renewal.status
  if (sale.phase === 'released') return 'released'
  if (sale.confirmedAt) return 'active'

  return 'pending'
}

const WAITING_LIMIT = 100

/** Left out of lists, where nothing reads them. */
export const LIGHT = { simulated: 0, session: 0, retentionEmails: 0 }

function cursorFrom(value: string | undefined) {
  if (!value) return null
  try {
    const cursor = JSON.parse(Buffer.from(value, 'base64url').toString()) as {
      at?: unknown
      purchase?: unknown
    }
    const at = typeof cursor.at === 'string' ? new Date(cursor.at) : null

    if (!at || Number.isNaN(at.getTime()) || typeof cursor.purchase !== 'string')
      throw new Error('invalid cursor')

    return { at, purchase: cursor.purchase }
  } catch {
    throw new Error('Invalid billing cursor')
  }
}

const cursorFor = (sale: CheckoutRecord) =>
  Buffer.from(JSON.stringify({ at: sale.createdAt.toISOString(), purchase: sale._id })).toString(
    'base64url',
  )

function planRow(
  sale: CheckoutRecord,
  customer: { id: string; name: string; email: string } | null,
) {
  return {
    purchaseId: sale._id,
    teamId: sale.teamId,
    customer,
    plan: {
      audience: sale.quote.audience ?? 'personal',
      people: sale.quote.people ?? 1,
      interval: sale.quote.interval,
    },
    amount: { minor: sale.quote.amountMinor, currency: sale.quote.currency },
    boughtAt: sale.createdAt.toISOString(),
    state: billingState(sale),
  }
}

export async function labelsFor(sales: CheckoutRecord[]) {
  if (!sales.length) return { teams: new Map<string, string>(), people: new Map() }

  const teamsById = [...new Set(sales.map((sale) => sale.teamId))]
    .filter((id) => ObjectId.isValid(id))
    .map((id) => new ObjectId(id))
  const peopleById = [
    ...new Set(
      (
        await stockOrders()
          .find({
            $or: [
              { purchaseId: { $in: sales.map((sale) => sale._id) } },
              { _id: { $in: sales.map((sale) => sale._id) } },
            ],
          })
          .project({ userId: 1 })
          .toArray()
      ).map((order) => order.userId),
    ),
  ]
    .filter((id) => ObjectId.isValid(id))
    .map((id) => new ObjectId(id))
  const [teamDocs, people] = await Promise.all([
    teams()
      .find(
        { _id: { $in: teamsById }, deletedAt: { $exists: false } },
        { projection: { _id: 1, name: 1 } },
      )
      .toArray(),
    users()
      .find(
        { _id: { $in: peopleById }, deletedAt: { $exists: false } },
        { projection: { _id: 1, name: 1, email: 1 } },
      )
      .toArray(),
  ])

  return {
    teams: new Map(teamDocs.map((team) => [team._id.toHexString(), maskName(team.name)])),
    people: new Map(
      people.map((person) => [
        person._id.toHexString(),
        {
          id: person._id.toHexString(),
          name: maskName(person.name),
          email: maskEmail(person.email),
        },
      ]),
    ),
  }
}

export async function billingCustomers(input: {
  search?: string
  state?: BillingState
  limit: number
  cursor?: string
}) {
  const ids = input.search ? await purchaseIdsFor(input.search) : undefined

  if (ids && !ids.length) return { customers: [], total: 0, nextCursor: null }
  const filter = ids ? { _id: { $in: ids } } : {}
  const records = await cloudCheckouts()
    .find(filter, { projection: LIGHT })
    .sort({ createdAt: -1, _id: -1 })
    .toArray()
  const active = records.filter((sale) => hasPlan(sale))
  const filtered = active.filter((sale) => !input.state || billingState(sale) === input.state)
  const cursor = cursorFrom(input.cursor)
  const after = cursor
    ? filtered.filter(
        (sale) =>
          sale.createdAt < cursor.at ||
          (sale.createdAt.getTime() === cursor.at.getTime() && sale._id < cursor.purchase),
      )
    : filtered
  const page = after.slice(0, input.limit)

  if (!page.length) return { customers: [], total: filtered.length, nextCursor: null }
  const labels = await labelsFor(page)
  const byPurchase = new Map<string, StockOrder[]>()
  const pageIds = page.map((sale) => sale._id)
  const orders = await stockOrders()
    .find({ $or: [{ purchaseId: { $in: pageIds } }, { _id: { $in: pageIds } }] })
    .toArray()

  for (const order of orders) {
    const key = purchaseIdOf(order)

    byPurchase.set(key, [...(byPurchase.get(key) ?? []), order])
  }

  return {
    customers: page.map((sale) => ({
      ...planRow(
        sale,
        byPurchase.get(sale._id)?.[0]
          ? (labels.people.get(byPurchase.get(sale._id)![0]!.userId) ?? null)
          : null,
      ),
      team: { id: sale.teamId, name: labels.teams.get(sale.teamId) ?? '' },
    })),
    total: filtered.length,
    nextCursor: after.length > input.limit ? cursorFor(page.at(-1)!) : null,
  }
}

export async function billingSummary(now = new Date()) {
  const sales = await cloudCheckouts().find({}, { projection: LIGHT }).toArray()
  const counts = Object.fromEntries(BILLING_STATES.map((state) => [state, 0])) as Record<
    BillingState,
    number
  >
  let customers = 0
  const waiting: CheckoutRecord[] = []
  const unanswered = new Set(
    await cloudBillingActions().distinct('purchaseId', {
      status: 'pending',
      createdAt: { $lte: new Date(now.getTime() - ACTION_UNANSWERED_MS) },
    }),
  )

  for (const sale of sales) {
    if (!hasPlan(sale)) continue
    customers += 1
    counts[billingState(sale)] += 1
    if (
      unanswered.has(sale._id) ||
      sale.failedRefunds?.length ||
      (!sale.refundedAt && (needsPerson(sale) || paysForMore(sale)))
    )
      waiting.push(sale)
  }
  waiting.sort((one, other) => one.createdAt.getTime() - other.createdAt.getTime())
  const shown = waiting.slice(0, WAITING_LIMIT)
  const labels = await labelsFor(shown)

  return {
    generatedAt: now.toISOString(),
    total: customers,
    states: counts,
    waitingTotal: waiting.length,
    waiting: shown.map((sale) => ({
      purchaseId: sale._id,
      team: { id: sale.teamId, name: labels.teams.get(sale.teamId) ?? '' },
      boughtAt: sale.createdAt.toISOString(),
      ...(unanswered.has(sale._id)
        ? { reason: 'action_unanswered', actions: [] }
        : (waitingFor(sale) ?? { reason: sale.review ?? 'renewal_review', actions: [] })),
    })),
  }
}
