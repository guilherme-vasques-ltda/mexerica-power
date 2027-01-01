import { ordersInPurchase, releaseReservation } from '../cloud-stock/orders'

import type { CheckoutRecord } from '../cloud-checkout/store'
import type { ClientSession } from 'mongodb'

/** The computers a refused plan change had reserved go back to the stock. The units left. */
export async function releaseAddedUnits(sale: CheckoutRecord, session: ClientSession) {
  await releaseReservation(sale._id, session)
  const left = new Set((await ordersInPurchase(sale._id, session)).map(({ _id }) => _id))

  return (sale.units ?? []).filter(({ orderId }) => left.has(orderId))
}
