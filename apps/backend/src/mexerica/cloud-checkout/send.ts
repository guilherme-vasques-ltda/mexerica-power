// Sending the checkout command. A result that never arrived is looked up before anything is sent
// again, and only an order still inside its window is ever sent.

import { canStartCheckout, prepareCloudCheckout } from '../cloud-commerce/checkout'
import { stockOrders } from '../cloud-stock/store'

import { cloudCheckouts } from './store'

import type { SalePorts } from './ports'

/** Longer than a provider call may take. */
const SENDING_MS = 60_000

export async function sendCheckout(orderId: string, ports: SalePorts, now: Date): Promise<void> {
  const [order, record] = await Promise.all([
    stockOrders().findOne({ _id: orderId }),
    cloudCheckouts().findOne({ _id: orderId }),
  ])

  if (!order || !record || !canStartCheckout(order, now)) return
  if (record.phase !== 'pending' && record.phase !== 'sent') return
  if (record.phase === 'sent' && (await ports.find(orderId)) !== 'absent') return
  const intent = prepareCloudCheckout(
    order,
    await ports.offer(order),
    await ports.preview(order),
    now,
  )

  if (!intent) return
  // From the phase just read, so a send that started meanwhile is never taken for a first one.
  const claimed = await cloudCheckouts().updateOne(
    {
      _id: orderId,
      phase: record.phase,
      $or: [{ sendingUntil: { $exists: false } }, { sendingUntil: { $lte: now } }],
    },
    { $set: { phase: 'sent', sendingUntil: new Date(now.getTime() + SENDING_MS) } },
  )

  if (claimed.matchedCount) await ports.attach(intent)
}
