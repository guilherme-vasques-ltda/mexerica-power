import { advanceCloudRenewal } from '../cloud-commerce/renewal-events'
import { deliverRenewalAction } from '../cloud-commerce/renewal-delivery'
import { cloudCheckouts } from '../cloud-checkout/store'
import { stockOrders } from '../cloud-stock/store'

import type { RenewalPorts } from '../cloud-commerce/renewal-events'
import type { RenewalCommand } from '../cloud-commerce/renewal-delivery'
import type { SalePorts } from '../cloud-checkout/ports'
import type { SimulatorSettings } from './types'

export function createSimulatorRenewal(
  ports: SalePorts,
  settings: SimulatorSettings,
): RenewalPorts {
  return {
    graceMs: settings.graceMs,
    keepMs: settings.keepMs,
    read: async ({ orderId }) => {
      const found = await ports.find(orderId)

      return found === 'absent' || !found.cycle || !found.stripe
        ? null
        : { cycle: found.cycle, stripe: found.stripe, autumn: found.autumn }
    },
  }
}

export async function deliverSimulatorRenewal(command: RenewalCommand, now: () => Date) {
  if (command.kind === 'suspend' || command.kind === 'retain')
    await stockOrders().updateOne(
      { _id: command.orderId, status: 'linked', generation: command.generation },
      { $set: { 'access.suspendedAt': now() } },
    )
  else if (command.kind === 'resume')
    await stockOrders().updateOne(
      { _id: command.orderId, status: 'linked', generation: command.generation },
      { $unset: { 'access.suspendedAt': '' } },
    )
}

export function createSimulatorRenewalPasses(
  renewal: RenewalPorts,
  deliver: (command: RenewalCommand) => Promise<void>,
  now: () => Date,
) {
  async function renewalPass(at = now()) {
    const due = await cloudCheckouts()
      .find(
        {
          phase: { $in: ['linked', 'open'] },
          confirmedAt: { $lte: at },
          reclaiming: { $exists: false },
        },
        { projection: { _id: 1 } },
      )
      .sort({ checkedAt: 1 })
      .limit(100)
      .toArray()
    const failed: string[] = []

    for (const { _id } of due)
      await advanceCloudRenewal(_id, renewal, at).catch(() => failed.push(_id))

    return { checked: due.length, failed }
  }

  async function deliveryPass(at = now()) {
    const due = await cloudCheckouts()
      .find(
        {
          phase: { $in: ['linked', 'open'] },
          'renewal.pending.0': { $exists: true },
          reclaiming: { $exists: false },
        },
        { projection: { _id: 1 } },
      )
      .sort({ checkedAt: 1 })
      .limit(100)
      .toArray()
    const failed: string[] = []

    for (const { _id } of due)
      await deliverRenewalAction(_id, deliver, at, 60_000).catch(() => failed.push(_id))

    return { checked: due.length, failed }
  }

  return { renewalPass, deliveryPass }
}
