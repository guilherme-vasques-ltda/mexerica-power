// The two entries for events, each with its own verification. An event is stored before it is
// accepted and then only wakes the reconciliation of the orders it points to.

import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'

import { advanceCheckout } from './reconcile'
import { noteFailedRefunds } from './refund-failed'
import { cloudCheckouts, cloudSaleEvents, ensureCheckoutIndexes } from './store'

import type { SaleEvent, SalePorts } from './ports'
import type { SaleSource } from './store'

/** By the most specific reference the event carries. */
async function ordersOf({
  orderId,
  invoiceId,
  subscriptionId,
  stripeCustomerId,
  teamId,
}: SaleEvent) {
  const filters = [
    orderId && { _id: orderId },
    invoiceId && { 'cycle.invoiceId': invoiceId },
    subscriptionId && { 'cycle.subscriptionId': subscriptionId },
    stripeCustomerId && { 'session.stripeCustomerId': stripeCustomerId },
    teamId && { teamId },
  ]

  for (const filter of filters) {
    if (!filter) continue
    const found = await cloudCheckouts()
      .find(filter, { projection: { _id: 1 } })
      .toArray()

    if (found.length) return found.map((record) => record._id)
  }

  return []
}

/**
 * Throws only for an event that cannot be trusted or stored. A failed reconciliation does not
 * refuse it: the periodic pass takes the order up again. Nothing else looks for a refund the bank
 * sent back, so without that answer the event is refused and comes again.
 */
export async function receiveSaleEvent(
  source: SaleSource,
  rawBody: string,
  signature: string,
  ports: SalePorts,
  now = new Date(),
): Promise<string[]> {
  const event = ports.verify[source](rawBody, signature)

  if (!event || event.environment !== ports.environment)
    throw new AppError(401, 'invalid_event', 'This event could not be verified')

  await ensureCheckoutIndexes()
  const orderIds = await ordersOf(event)

  await cloudSaleEvents().updateOne(
    { source, eventId: event.id },
    { $setOnInsert: { _id: randomUUID(), receivedAt: now }, $set: { orderIds } },
    { upsert: true },
  )
  for (const orderId of orderIds) {
    await advanceCheckout(orderId, ports, now).catch(() => null)
    await noteFailedRefunds(orderId, ports, now)
  }

  return orderIds
}
