// Sending the checkout command. A result that never arrived is looked up before anything is sent
// again, and only an order still inside its window is ever sent.

import { randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { withTransaction } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

import { canStartCheckout, prepareCloudCheckout } from '../cloud-commerce/checkout'
import { stockOrders } from '../cloud-stock/store'

import { attachInTime } from './attach'
import { cloudCheckouts } from './store'

import type { SalePorts } from './ports'
import type { CheckoutRecord } from './store'

/** Longer than a provider call may take. */
const SENDING_MS = 60_000

async function claimSend(record: CheckoutRecord, teamId: ObjectId, now: Date) {
  let claimed = false

  await withTransaction(async (session) => {
    claimed = false
    const active = await teams().updateOne(
      { _id: teamId, deletedAt: { $exists: false } },
      { $set: { cloudCheckoutFence: randomUUID() } },
      { session },
    )

    if (!active.matchedCount) return
    const sent = await cloudCheckouts().updateOne(
      {
        _id: record._id,
        teamId: record.teamId,
        phase: record.phase,
        $or: [{ sendingUntil: { $exists: false } }, { sendingUntil: { $lte: now } }],
      },
      { $set: { phase: 'sent', sendingUntil: new Date(now.getTime() + SENDING_MS) } },
      { session },
    )

    if (sent.matchedCount) claimed = true
    else await session.abortTransaction()
  })

  return claimed
}

export async function sendCheckout(orderId: string, ports: SalePorts, now: Date): Promise<void> {
  const [order, record] = await Promise.all([
    stockOrders().findOne({ _id: orderId }),
    cloudCheckouts().findOne({ _id: orderId }),
  ])

  if (
    !order ||
    !record ||
    order.teamId !== record.teamId ||
    !ObjectId.isValid(order.teamId) ||
    !canStartCheckout(order, now)
  )
    return
  if (record.phase !== 'pending' && record.phase !== 'sent') return
  const teamId = new ObjectId(order.teamId)
  const active = await teams().findOne(
    { _id: teamId, deletedAt: { $exists: false } },
    { projection: { _id: 1 } },
  )

  if (!active) return
  if (record.phase === 'sent' && (await ports.find(orderId)) !== 'absent') return
  const intent = prepareCloudCheckout(
    order,
    await ports.offer(order),
    await ports.preview(order),
    now,
    record.returnUrl,
  )

  if (intent && (await claimSend(record, teamId, now))) await attachInTime(ports, intent)
}
