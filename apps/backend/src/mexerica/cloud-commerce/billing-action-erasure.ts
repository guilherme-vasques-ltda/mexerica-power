// Money already on its way back must arrive even after its team's data is erased.
import { cloudBillingActions } from '../cloud-checkout/store'

import type { CloudBillingAction } from '../cloud-checkout/store'

const ERASED = { teamId: '', operatorId: '', reason: '', fingerprint: '' }

/** Only the purchase id, the payment, the amount and the provider key are left of it. */
export const isErased = (action: CloudBillingAction) => action.teamId === ERASED.teamId

export async function eraseBillingActions(teamId: string | RegExp) {
  const kept = await cloudBillingActions().updateMany(
    { teamId, status: 'pending', 'command.action': 'refund' },
    { $set: ERASED, $unset: { priorStatus: '' } },
  )
  const erased = await cloudBillingActions().deleteMany({ teamId })

  return { ...erased, deletedCount: erased.deletedCount + kept.modifiedCount }
}
