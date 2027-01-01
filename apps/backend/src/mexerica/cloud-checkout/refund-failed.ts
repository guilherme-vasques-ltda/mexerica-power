import { notifyOnce } from './operator-notices'
import { cloudCheckouts } from './store'

import type { SalePorts } from './ports'

/** A bank may send the money back days after the refund was taken as done. */
export async function noteFailedRefunds(orderId: string, ports: SalePorts, now: Date) {
  for (const refund of (await ports.failedRefunds?.(orderId)) ?? []) {
    const noted = await cloudCheckouts().updateOne(
      { _id: orderId, 'failedRefunds.id': { $ne: refund.id }, settledRefunds: { $ne: refund.id } },
      { $push: { failedRefunds: refund } },
    )

    if (noted.modifiedCount)
      await notifyOnce(
        orderId,
        'needs_person',
        ports,
        `needs_person:refund_failed:${refund.id}`,
        now,
      )
  }
}
