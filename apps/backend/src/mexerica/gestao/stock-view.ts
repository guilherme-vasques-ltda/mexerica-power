import {
  EXPIRING_WITHIN_MS,
  SIGNAL_MAX_AGE_MS,
  STOCK_LOW_STOCK_AT,
  STOCK_OFFER,
} from '../cloud-stock/store'
import { purchaseIdOf, unitOf } from '../cloud-stock/orders'

import type { StockMachine, StockOrder } from '../cloud-stock/store'
import type { saleSummaries } from '../cloud-checkout/summary'

/** A reservation older than this and still not linked is shown as stuck. */
export const STALLED_RESERVATION_MS = 30 * 60_000
/** How many of each the stock and the sale hand over at once. */
export const STOCK_PAGE = 500

const signalOf = (machine: StockMachine, now: Date) =>
  !machine.lastSignalAt
    ? 'never'
    : now.getTime() - machine.lastSignalAt.getTime() > SIGNAL_MAX_AGE_MS
      ? 'stale'
      : 'recent'

function expiring(machine: StockMachine, now: Date) {
  if (!machine.terms) return false
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())

  return machine.terms.paidUntil.getTime() < today + EXPIRING_WITHIN_MS
}

/** One word for the row, the most pressing reason first. */
function stateOf(machine: StockMachine, order: StockOrder | undefined, free: boolean, now: Date) {
  if (machine.blocked) return 'blocked'
  if (order) return order.status
  if (machine.reentryRequired) return 'reentry'
  if (expiring(machine, now)) return 'expiring'
  if (free) return 'available'
  if (!machine.verified) return 'unverified'
  if (signalOf(machine, now) !== 'recent') return 'offline'
  if (!machine.healthy) return 'unhealthy'

  return 'unfit'
}

/** The reasons the sale writes for waiting; any other text stays on the server. */
const BLOCKS = [
  'session_unconfirmed',
  'provider_mismatch',
  'payment_not_confirmed',
  'paid_after_release',
  'machine_unavailable',
  'partial_delivery',
  'refund_requested',
  'refund_disputed',
  'refund_incomplete',
  'refund_failed',
  'refunded',
  'plan_not_granted',
  'forbidden',
]

type Sale = Omit<Awaited<ReturnType<typeof saleSummaries>>[number], 'purchaseId' | 'unit'> & {
  purchaseId?: string
  unit?: number
}

/** Why a reservation will not become a delivery by itself. */
function attentionOf(order: StockOrder, machine: StockMachine | undefined, now: Date) {
  if (order.status !== 'reserved') return null
  const ready =
    machine &&
    machine.generation === order.generation &&
    machine.verified &&
    !machine.blocked &&
    machine.healthy &&
    signalOf(machine, now) === 'recent'

  if (!ready) return 'machine'
  // The sale side's own deadline, when it gave one. It never frees the machine by itself.
  if (order.expiresAt) return order.expiresAt <= now ? 'expired' : null

  return now.getTime() - order.createdAt.getTime() > STALLED_RESERVATION_MS ? 'stalled' : null
}

/**
 * One order from what the stock holds and what the sale confirmed. A released order is no longer
 * in the stock, so only the sale still has it.
 */
function orderView(
  order: StockOrder | undefined,
  sale: Sale | undefined,
  machine: StockMachine | undefined,
  now: Date,
) {
  const sold = ['linked', 'released', 'refund_requested', 'refunded', 'closed'].includes(
    sale?.state ?? '',
  )
    ? sale!.state
    : 'reserved'
  const blockedBy = sale?.blockedBy ?? order?.linkIssue ?? null

  return {
    id: (order?._id ?? sale?.orderId)!,
    purchaseId: order ? purchaseIdOf(order) : (sale!.purchaseId ?? sale!.orderId),
    unit: order ? unitOf(order) : (sale!.unit ?? 1),
    machineId: (order?.machineId ?? sale?.machineId)!,
    // Only which offer: the price and billing country of the quote are the buyer's.
    offerId: order?.quote.offerId ?? null,
    status: order?.status ?? sold,
    checkout: sale?.state ?? null,
    // No sale record means nobody knows whether it was paid.
    payment: sale?.payment ?? ('unknown' as const),
    blockedBy: blockedBy && (BLOCKS.includes(blockedBy) ? blockedBy : 'other'),
    attention: order ? attentionOf(order, machine, now) : null,
    createdAt: (order?.createdAt ?? sale!.createdAt).toISOString(),
    expiresAt: order?.expiresAt?.toISOString() ?? null,
    checkoutOpenedAt: sale?.checkoutOpenedAt?.toISOString() ?? null,
    confirmedAt: sale?.confirmedAt?.toISOString() ?? null,
    closedAt: sale?.closedAt?.toISOString() ?? null,
    linkedAt: order?.linkedAt?.toISOString() ?? null,
  }
}

export function stockView(
  stock: { machines: StockMachine[]; orders: StockOrder[] },
  sales: Sale[],
  eligible: ReadonlySet<string>,
  now: Date,
  addresses: ReadonlySet<string> = new Set(),
) {
  const activeOrders = stock.orders.filter((order) => order.status !== 'closed')
  const orders = new Map(activeOrders.map((order) => [order.machineId, order]))
  const machines = new Map(stock.machines.map((machine) => [machine._id, machine]))
  const byOrder = new Map(sales.map((sale) => [sale.orderId, sale]))
  const held = new Set(stock.orders.map((order) => order._id))

  return {
    generatedAt: now.toISOString(),
    terms: true,
    offer: { ...STOCK_OFFER, vacancies: eligible.size, lowStockAt: STOCK_LOW_STOCK_AT },
    machines: stock.machines.map((machine) => ({
      id: machine._id,
      provider: machine.provider,
      providerRef: machine.providerRef,
      region: machine.region,
      place: machine.place ?? null,
      terms: machine.terms
        ? {
            costMinor: machine.terms.costMinor,
            currency: machine.terms.currency,
            paidUntil: machine.terms.paidUntil.toISOString().slice(0, 10),
          }
        : null,
      hasAddress: addresses.has(machine._id),
      generation: machine.generation,
      verified: machine.verified,
      blocked: machine.blocked,
      healthy: machine.healthy ?? null,
      signal: signalOf(machine, now),
      size: machine.size
        ? {
            vcpus: machine.size.vcpus,
            memoryGb: machine.size.memoryGb,
            diskGb: machine.size.diskGb,
          }
        : null,
      lastSignalAt: machine.lastSignalAt?.toISOString() ?? null,
      createdAt: machine.createdAt.toISOString(),
      state: stateOf(machine, orders.get(machine._id), eligible.has(machine._id), now),
    })),
    orders: [
      ...stock.orders.map((order) =>
        orderView(order, byOrder.get(order._id), machines.get(order.machineId), now),
      ),
      ...sales
        .filter((sale) => !held.has(sale.orderId))
        .map((sale) => orderView(undefined, sale, machines.get(sale.machineId), now)),
    ],
    truncated:
      stock.machines.length >= STOCK_PAGE ||
      stock.orders.length >= STOCK_PAGE ||
      sales.length >= STOCK_PAGE,
  }
}
