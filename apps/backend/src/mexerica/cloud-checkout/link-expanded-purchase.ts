import { createCommerceReader } from '../cloud-commerce/reading'
import { rebindRenewal } from '../cloud-commerce/renewal-state'
import { linkPaidPurchase, ordersInPurchase } from '../cloud-stock/orders'
import { notifyOnce } from './operator-notices'
import { replaceUnavailableUnits } from './replace'
import { cloudCheckouts } from './store'
import { REFUND_AFTER_PAYMENT_MS } from './timing'

import type { CheckoutRecord } from './store'
import type { SalePorts } from './ports'

/** Delivers a paid expansion through the same checked, idempotent machine-link path as a sale. */
export async function linkPaidExpansion(record: CheckoutRecord, ports: SalePorts, now: Date) {
  if (record.billingActionId || !['active', 'ending'].includes(record.renewal?.status ?? '')) return
  const units = await ordersInPurchase(record._id)

  if (!units.some((unit) => unit.status === 'reserved')) return
  const found = await ports.find(record._id)

  if (found === 'absent' || !found.cycle || !found.stripe || !found.autumn) return
  const link = {
    ...found.cycle,
    orderId: record._id,
    teamId: record.teamId,
    generation: record.generation,
    stripeCustomerId: found.stripe.customerId,
    checkoutOpenedAt: found.openedAt,
    checkoutExpiresAt: found.expiresAt,
  }
  const read = createCommerceReader(
    async () => ({ link, stripe: found.stripe, autumn: found.autumn }),
    now,
  )

  let linked = await linkPaidPurchase(record._id, read, now, rebindRenewal)
  const moved = await replaceUnavailableUnits(record._id, now)

  for (const unit of moved)
    await notifyOnce(
      record._id,
      'moved',
      ports,
      `moved:${unit._id}:${unit.machineId}:${String(unit.generation)}`,
      now,
    )
  if (moved.length) linked = await linkPaidPurchase(record._id, read, now, rebindRenewal)
  if (
    linked.some(
      ({ status, machineUnavailableAt }) =>
        status === 'reserved' &&
        machineUnavailableAt &&
        now.getTime() - machineUnavailableAt.getTime() >= REFUND_AFTER_PAYMENT_MS,
    )
  )
    await notifyOnce(record._id, 'needs_person', ports, 'needs_person:expansion_waiting', now)
  const active = linked.filter((unit) => unit.status !== 'closed')

  if (active.length && active.every((unit) => unit.status === 'linked'))
    await cloudCheckouts().updateOne(
      {
        _id: record._id,
        phase: 'linked',
        billingActionId: { $exists: false },
        expansionDeliveryPending: true,
      },
      { $unset: { expansionDeliveryPending: '' } },
    )
}
