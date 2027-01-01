import { advanceCloudRenewal } from '../cloud-commerce/renewal-events'
import { deliverRenewalAction } from '../cloud-commerce/renewal-delivery'
import { cloudCheckouts } from '../cloud-checkout/store'
import { applyRenewalAccess, isAccessAction } from '../cloud-binding/renewal-access'

import type { Filter } from 'mongodb'
import type { CheckoutRecord } from '../cloud-checkout/store'
import type { SessionDeps } from '../cloud-binding/sessions'
import type { RenewalPorts } from '../cloud-commerce/renewal-events'
import type { RenewalCommand } from '../cloud-commerce/renewal-delivery'
import type { SalePorts } from '../cloud-checkout/ports'

export function createSaleRenewal(
  ports: SalePorts,
  settings: Pick<RenewalPorts, 'graceMs' | 'keepMs'>,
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

export async function deliverSaleRenewal(
  command: RenewalCommand,
  now: () => Date,
  sessions?: SessionDeps,
) {
  if (isAccessAction(command)) await applyRenewalAccess(command, now(), sessions)
}

/** Whoever waited longest goes first. The turn is spent before trying, so a failure never holds it. */
async function inTurns(
  turn: 'renewalTriedAt' | 'deliveryTriedAt',
  only: Filter<CheckoutRecord>,
  at: Date,
  attempt: (orderId: string) => Promise<unknown>,
) {
  const due = await cloudCheckouts()
    .find(
      { ...only, phase: { $in: ['linked', 'open'] }, reclaiming: { $exists: false } },
      { projection: { _id: 1 } },
    )
    .sort({ [turn]: 1 })
    .limit(100)
    .toArray()
  const failed: string[] = []

  for (const { _id } of due)
    try {
      await cloudCheckouts().updateOne({ _id }, { $set: { [turn]: at } })
      await attempt(_id)
    } catch {
      failed.push(_id)
    }

  return { checked: due.length, failed }
}

export function createSaleRenewalPasses(
  renewal: RenewalPorts,
  deliver: (command: RenewalCommand) => Promise<void>,
  now: () => Date,
) {
  const renewalPass = (at = now()) =>
    inTurns('renewalTriedAt', { confirmedAt: { $lte: at } }, at, (id) =>
      advanceCloudRenewal(id, renewal, at),
    )
  const deliveryPass = (at = now()) =>
    inTurns('deliveryTriedAt', { 'renewal.pending.0': { $exists: true } }, at, (id) =>
      deliverRenewalAction(id, deliver, at, 60_000),
    )

  return { renewalPass, deliveryPass }
}
