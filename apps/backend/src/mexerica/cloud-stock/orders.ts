// Reserving the last machine and linking it to a team. Both run in a transaction, so two buyers
// never get one machine and a repeated call never makes a second order or device.

import { randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { insertBoxAgentDevice } from '@/lib/agent/devices/store'
import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { eligibleMachines, healthyMachine } from './machines'
import { covers } from './commerce'
import { STOCK_OFFER, ensureStockIndexes, stockMachines, stockOrders } from './store'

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

/** The team's own order, never another team's. */
export const teamOrder = (teamId: string) => stockOrders().findOne({ teamId })

export async function reserveMachine(
  input: {
    teamId: string
    userId: string
    attemptKey: string
    quote: StockQuote
    expiresAt?: Date
  },
  now = new Date(),
  /** Written in the reservation's own transaction: both exist or neither does. */
  alsoWrite?: (order: StockOrder, session: ClientSession) => Promise<unknown>,
): Promise<StockOrder> {
  const { teamId, userId, attemptKey, quote, expiresAt } = input

  if (quote.offerId !== STOCK_OFFER.id)
    throw new AppError(409, 'offer_unavailable', 'This offer is not available')

  await requireAdministrator(userId, teamId)
  await ensureStockIndexes()
  const repeated = async () => {
    const order = await teamOrder(teamId)

    if (order && order.attemptKey !== attemptKey)
      throw new AppError(409, 'order_exists', 'This team already has an order')

    return order
  }
  const before = await repeated()

  if (before) return before
  const order: StockOrder = {
    _id: randomUUID(),
    teamId,
    userId,
    quote,
    attemptKey,
    machineId: '',
    generation: 0,
    status: 'reserved',
    createdAt: now,
    ...(expiresAt ? { expiresAt } : {}),
  }

  try {
    await withTransaction(async (session) => {
      const machine = await stockMachines().findOneAndUpdate(
        eligibleMachines(now),
        { $set: { orderId: order._id } },
        { session, sort: { createdAt: 1 } },
      )

      if (!machine) throw new AppError(409, 'out_of_stock', 'No computer is available')
      order.machineId = machine._id
      order.generation = machine.generation
      await stockOrders().insertOne({ ...order }, { session })
      await alsoWrite?.(order, session)
    })
  } catch (error) {
    // The same call running twice: the other one made the order.
    const won = await repeated()

    if (won) return won
    throw error
  }

  return order
}

/**
 * Drops a reservation that was never linked and returns its machine to the stock. The caller
 * proves first that no payment can still happen, and keeps the order's history.
 */
export async function releaseReservation(
  orderId: string,
  session: ClientSession,
): Promise<boolean> {
  const order = await stockOrders().findOneAndDelete(
    { _id: orderId, status: 'reserved' },
    { session },
  )

  if (!order) return false
  await stockMachines().updateOne(
    { _id: order.machineId, orderId },
    { $unset: { orderId: '' } },
    { session },
  )

  return true
}

/**
 * Links the reserved machine once the sale side covers the frozen quote. Any event may call it,
 * any number of times and in any order. Anything else leaves the order reserved and its machine
 * held: time alone never returns it to the stock.
 */
export async function linkPaidOrder(
  orderId: string,
  readCommerce: ReadCommerce,
  now = new Date(),
): Promise<StockOrder> {
  const read = async () => {
    const order = await stockOrders().findOne({ _id: orderId })

    if (!order) throw new AppError(404, 'not_found', 'Order not found')

    return order
  }
  const order = await read()

  if (order.status === 'linked') return order
  if (!covers(await readCommerce(order), order.quote, now)) return order
  await requireAdministrator(order.userId, order.teamId)
  await withTransaction(async (session) => {
    const deviceId = randomUUID()
    const claimed = await stockOrders().updateOne(
      { _id: orderId, status: 'reserved' },
      { $set: { status: 'linked', deviceId, linkedAt: now } },
      { session },
    )

    if (!claimed.matchedCount) return
    const healthy = await stockMachines().findOne(
      { ...healthyMachine(now), orderId, generation: order.generation },
      { session },
    )

    if (!healthy) throw new AppError(409, 'machine_unavailable', 'The computer is not ready')
    await insertBoxAgentDevice(
      order.userId,
      {
        deviceId,
        label: 'Cloud computer',
        platform: 'linux',
        allowLocalExec: false,
        box: { provider: 'stock', teamId: order.teamId },
      },
      undefined,
      false,
      session,
    )
  })

  return read()
}
