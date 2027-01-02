// Reserving the last machine and linking it to a team. Both run in a transaction, so two buyers
// never get one machine and a repeated call never makes a second order or device.

import { randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { insertBoxAgentDevice } from '@/lib/agent/devices/store'
import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { recordDeliveredComputer } from '../cloud-history/delivery'
import { ensureCloudHistoryIndexes } from '../cloud-history/store'
import { eligibleMachines, healthyMachine } from './machines'
import { covers, purchaseIdOf } from './commerce'
import { STOCK_OFFER, ensureStockIndexes, stockMachines, stockOrders } from './store'
import { requireSeatsCoverCurrentMembers } from './seat-check'

import type { ReadCommerce, StockQuote } from './commerce'
import type { StockOrder } from './store'
import type { ClientSession } from 'mongodb'

async function requireAdministrator(userId: string, teamId: string) {
  const member =
    ObjectId.isValid(userId) &&
    ObjectId.isValid(teamId) &&
    (await db()
      .collection('teams')
      .findOne({
        _id: new ObjectId(teamId),
        deletedAt: { $exists: false },
        members: {
          $elemMatch: {
            userId: new ObjectId(userId),
            role: 'ADMINISTRATOR',
            deletedAt: { $exists: false },
          },
        },
      }))

  if (!member) throw new AppError(403, 'forbidden', 'Only a team administrator can order')
}

/** The team's first unit, never another team's. */
export const teamOrder = (teamId: string) =>
  stockOrders().findOne(
    { teamId, status: { $in: ['reserved', 'linked'] } },
    { sort: { unit: 1, createdAt: 1 } },
  )

export { purchaseIdOf }
export const unitOf = (order: StockOrder) => order.unit ?? 1

/** Legacy orders had no purchase id, so their own id is the one-unit purchase id. */
export const ordersInPurchase = (purchaseId: string, session?: ClientSession) =>
  stockOrders()
    .find({ $or: [{ purchaseId }, { _id: purchaseId }] }, { session })
    .sort({ unit: 1, _id: 1 })
    .toArray()

export async function reserveMachine(
  input: {
    teamId: string
    userId: string
    attemptKey: string
    quote: StockQuote
    expiresAt?: Date
    computerName?: string
  },
  now = new Date(),
  /** Written in the reservation's own transaction: both exist or neither does. */
  alsoWrite?: (order: StockOrder, session: ClientSession, units: StockOrder[]) => Promise<unknown>,
): Promise<StockOrder> {
  const { teamId, userId, attemptKey, quote, expiresAt, computerName } = input

  if (quote.offerId !== STOCK_OFFER.id)
    throw new AppError(409, 'offer_unavailable', 'This offer is not available')

  await requireAdministrator(userId, teamId)
  await ensureStockIndexes()
  const repeated = async () => {
    const orders = await stockOrders()
      .find({ teamId, status: { $in: ['reserved', 'linked'] } })
      .sort({ unit: 1, createdAt: 1 })
      .toArray()
    const order = orders[0]

    if (orders.some((unit) => unit.attemptKey !== attemptKey))
      throw new AppError(409, 'order_exists', 'This team already has an order')

    return order
  }
  const before = await repeated()

  if (before) return before
  const units = quote.units ?? 1

  if (!Number.isSafeInteger(units) || units < 1 || units > 20)
    throw new AppError(409, 'offer_unavailable', 'This offer is not available')

  const purchaseId = randomUUID()
  const reserved: StockOrder[] = []

  try {
    await withTransaction(async (session) => {
      reserved.length = 0
      if (quote.people !== undefined)
        await requireSeatsCoverCurrentMembers(teamId, quote.people, session)
      for (let unit = 1; unit <= units; unit++) {
        const order: StockOrder = {
          _id: unit === 1 ? purchaseId : randomUUID(),
          purchaseId,
          unit,
          teamId,
          userId,
          quote,
          attemptKey,
          machineId: '',
          generation: 0,
          status: 'reserved',
          createdAt: now,
          ...(expiresAt ? { expiresAt } : {}),
          ...(computerName ? { computerName } : {}),
        }
        const machine = await stockMachines().findOneAndUpdate(
          eligibleMachines(now),
          { $set: { orderId: order._id } },
          { session, sort: { createdAt: 1 } },
        )

        if (!machine) throw new AppError(409, 'out_of_stock', 'No computer is available')
        order.machineId = machine._id
        order.generation = machine.generation
        await stockOrders().insertOne(order, { session })
        reserved.push(order)
      }
      await alsoWrite?.(reserved[0]!, session, reserved)
    })
  } catch (error) {
    // The same call running twice: the other one made the order.
    const won = await repeated()

    if (won) return won
    throw error
  }

  return reserved[0]!
}

/**
 * Drops a reservation that was never linked and returns its machine to the stock. The caller
 * proves first that no payment can still happen, and keeps the order's history.
 */
export async function releaseReservation(
  purchaseId: string,
  session: ClientSession,
): Promise<boolean> {
  const units = await ordersInPurchase(purchaseId, session)
  let released = false

  for (const order of units) {
    if (order.status !== 'reserved') continue
    const removed = await stockOrders().deleteOne(
      { _id: order._id, status: 'reserved' },
      { session },
    )

    if (!removed.deletedCount) continue
    released = true
    await stockMachines().updateOne(
      { _id: order.machineId, orderId: order._id },
      { $unset: { orderId: '' } },
      { session },
    )
  }

  return released
}

/**
 * Links the reserved machine once the sale side covers the frozen quote. Any event may call it,
 * any number of times and in any order. Anything else leaves the order reserved and its machine
 * held: time alone never returns it to the stock.
 */
export async function linkPaidPurchase(
  purchaseId: string,
  readCommerce: ReadCommerce,
  now = new Date(),
  onLinked?: (before: StockOrder, order: StockOrder, session: ClientSession) => Promise<void>,
): Promise<StockOrder[]> {
  const units = await ordersInPurchase(purchaseId)
  const order = units.find((unit) => unit._id === purchaseId) ?? units[0]

  if (!order) throw new AppError(404, 'not_found', 'Order not found')
  if (!covers(await readCommerce(order), order.quote, now)) return units
  await requireAdministrator(order.userId, order.teamId)
  await ensureCloudHistoryIndexes()

  for (const unit of units) {
    if (unit.status !== 'reserved') continue
    await withTransaction(async (session) => {
      const current = await stockOrders().findOne(
        {
          _id: unit._id,
          status: 'reserved',
          refundRequested: { $ne: true },
          deliveryPaused: { $ne: true },
        },
        { session },
      )

      if (!current) return
      const healthy = await stockMachines().findOne(
        {
          ...healthyMachine(now),
          orderId: current._id,
          generation: current.generation,
        },
        { session },
      )

      if (!healthy) {
        await stockOrders().updateOne(
          { _id: current._id, status: 'reserved' },
          {
            $set: {
              linkIssue: 'machine_unavailable',
              machineUnavailableAt: current.machineUnavailableAt ?? now,
            },
          },
          { session },
        )

        return
      }
      const deviceId = randomUUID()
      const claimed = await stockOrders().updateOne(
        {
          _id: current._id,
          status: 'reserved',
          refundRequested: { $ne: true },
          deliveryPaused: { $ne: true },
        },
        {
          $set: { status: 'linked', deviceId, linkedAt: now },
          $unset: { linkIssue: '', machineUnavailableAt: '' },
        },
        { session },
      )

      if (!claimed.matchedCount) return
      await insertBoxAgentDevice(
        current.userId,
        {
          deviceId,
          label: current.computerName ?? 'Cloud computer',
          platform: 'linux',
          allowLocalExec: false,
          box: { provider: 'stock', agentOnly: true, teamId: current.teamId },
        },
        undefined,
        false,
        session,
      )
      await recordDeliveredComputer(current, deviceId, now, session)
      await onLinked?.(current, { ...current, status: 'linked', deviceId, linkedAt: now }, session)
    })
  }

  return ordersInPurchase(purchaseId)
}

/** Keeps the one-unit API's previous error behavior while purchases use per-unit waiting reasons. */
export async function linkPaidOrder(
  orderId: string,
  readCommerce: ReadCommerce,
  now = new Date(),
): Promise<StockOrder> {
  const requested = await stockOrders().findOne({ _id: orderId })

  if (!requested) throw new AppError(404, 'not_found', 'Order not found')
  const units = await linkPaidPurchase(purchaseIdOf(requested), readCommerce, now)
  const linked = units.find((order) => order._id === orderId) ?? requested

  if (
    linked.status === 'reserved' &&
    linked.linkIssue === 'machine_unavailable' &&
    unitCount(requested.quote) === 1
  )
    throw new AppError(409, 'machine_unavailable', 'The computer is not ready')

  return linked
}

const unitCount = (quote: StockQuote) => quote.units ?? 1
