import { ObjectId } from 'mongodb'

import { teams, users } from '@/lib/identity/shared'

import { machinesWithAddresses } from '../cloud-agent/address'
import { cloudHistory } from '../cloud-history/store'
import { cloudCheckouts } from '../cloud-checkout/store'
import { returnedMinor } from '../cloud-checkout/refund-failed'
import { saleSummaries } from '../cloud-checkout/summary'
import { stockMachines, stockOrders } from '../cloud-stock/store'

import { maskEmail, maskName } from './masking'
import { billingState, hasPlan } from './billing-data'
import { stockView } from './stock-view'

import type { CheckoutRecord } from '../cloud-checkout/store'
import type { SalePaymentPage, SalePorts } from '../cloud-checkout/ports'
import type { StockOrder } from '../cloud-stock/store'

async function personFor(id: string) {
  if (!ObjectId.isValid(id)) return null
  const person = await users().findOne(
    { _id: new ObjectId(id), deletedAt: { $exists: false } },
    { projection: { name: 1, email: 1 } },
  )

  return person ? { id, name: maskName(person.name), email: maskEmail(person.email) } : null
}

/** Read from the provider each time; null when it does not answer. */
export async function creditsOf(teamId: string, ports: Pick<SalePorts, 'creditBalance'>) {
  return ports.creditBalance?.(teamId).catch(() => null) ?? null
}

async function computersFor(sale: CheckoutRecord, orders: StockOrder[], now: Date) {
  const ids = [...new Set(orders.map((order) => order.machineId))]
  const machines = await stockMachines()
    .find({ _id: { $in: ids } })
    .toArray()
  const [sales, addresses] = await Promise.all([
    saleSummaries(1, sale._id),
    machinesWithAddresses(ids),
  ])
  const view = stockView({ machines, orders }, sales, new Set(), now, addresses)
  // A machine given back may already serve somebody else: then only the order is this customer's.
  const held = new Map(machines.map((machine) => [machine.orderId, machine._id]))

  return view.orders.map((order) => ({
    ...order,
    machine: view.machines.find(({ id }) => id === held.get(order.id)) ?? null,
  }))
}

export async function billingCustomer(input: {
  teamId: string
  purchaseId: string
  paymentsCursor?: string
  ports: SalePorts
  now: Date
}) {
  const sale = await cloudCheckouts().findOne({ _id: input.purchaseId, teamId: input.teamId })

  if (!sale || !hasPlan(sale)) return null
  const orders = await stockOrders()
    .find({ $or: [{ purchaseId: sale._id }, { _id: sale._id }] })
    .sort({ unit: 1, createdAt: 1 })
    .toArray()
  const teamId = ObjectId.isValid(sale.teamId) ? new ObjectId(sale.teamId) : null
  const [team, history, renewals, computers] = await Promise.all([
    teamId
      ? teams().findOne(
          { _id: teamId, deletedAt: { $exists: false } },
          { projection: { name: 1, members: 1 } },
        )
      : null,
    cloudHistory().find({ purchase: sale._id }).sort({ time: -1 }).toArray(),
    cloudHistory().countDocuments({ purchase: sale._id, kind: 'renewed' }),
    computersFor(sale, orders, input.now),
  ])
  let payments: SalePaymentPage | null

  try {
    payments = input.ports.payments
      ? await input.ports.payments(sale._id, input.paymentsCursor)
      : null
  } catch {
    payments = null
  }
  const credits = await creditsOf(sale.teamId, input.ports)
  const state = billingState(sale)
  const periodEnd = sale.renewal?.cycle.periodEnd ?? sale.cycle?.periodEnd ?? null
  const ends = state === 'ending' || state === 'retained' || state === 'ended'
  const safePayments =
    payments?.payments.map(
      ({
        id,
        date,
        description,
        amountMinor,
        refundedMinor: byProvider,
        currency,
        methodKind,
        lastFour,
        status,
      }) => {
        const refundedMinor = returnedMinor(sale, { id, refundedMinor: byProvider })

        return {
          id,
          date: date.toISOString(),
          description,
          amountMinor,
          currency,
          methodKind,
          ...(lastFour && /^\d{4}$/.test(lastFour) ? { lastFour } : {}),
          status,
          ...(refundedMinor ? { refundedMinor } : {}),
        }
      },
    ) ?? null

  return {
    purchaseId: sale._id,
    team: { id: sale.teamId, name: maskName(team?.name) },
    customer: orders[0] ? await personFor(orders[0].userId) : null,
    plan: {
      audience: sale.quote.audience ?? 'personal',
      people: sale.quote.people ?? 1,
      interval: sale.quote.interval,
    },
    amount: { minor: sale.quote.amountMinor, currency: sale.quote.currency },
    seats: {
      paid: sale.quote.people ?? 1,
      used: team?.members.filter((member) => !member.deletedAt).length ?? 0,
    },
    boughtAt: sale.createdAt.toISOString(),
    currentPeriod: sale.renewal
      ? {
          startsAt: sale.renewal.cycle.periodStart.toISOString(),
          endsAt: sale.renewal.cycle.periodEnd.toISOString(),
        }
      : sale.cycle
        ? {
            startsAt: sale.cycle.periodStart.toISOString(),
            endsAt: sale.cycle.periodEnd.toISOString(),
          }
        : null,
    ...(ends ? { endsAt: periodEnd?.toISOString() ?? null } : {}),
    ...(!ends ? { renewsAt: periodEnd?.toISOString() ?? null } : {}),
    renewals,
    state,
    graceDate: sale.renewal?.graceUntil.toISOString() ?? null,
    keepDate: sale.renewal?.keepUntil?.toISOString() ?? null,
    computers,
    payments: safePayments,
    paymentsCursor: payments?.nextCursor ?? null,
    credits,
    history: history.map(({ kind, actor, paymentQuote, actionQuote, ...entry }) => ({
      kind,
      actor,
      ...(paymentQuote ? { paymentQuote } : {}),
      ...(actionQuote ? { actionQuote } : {}),
      time: entry.time.toISOString(),
      ...(entry.refund ? { refund: entry.refund } : {}),
      ...(entry.credits ? { credits: entry.credits } : {}),
      ...(entry.keepUntil ? { keepUntil: entry.keepUntil.toISOString() } : {}),
    })),
  }
}
