import { bindingOf, stillNeeded } from './renewal-state'

import type { RenewalRecord } from '../cloud-checkout/store'
import type { CloudSubscription, RenewalAction } from './renewal'

export function renewalRecord(
  previous: RenewalRecord | undefined,
  state: CloudSubscription,
  actions: RenewalAction[],
  now: Date,
): RenewalRecord {
  const revision = (previous?.revision ?? 0) + 1
  const pending = previous?.pending.filter(({ kind }) => stillNeeded(kind, state)) ?? []
  const allocations = state.allocations ?? [state.allocation]

  for (const kind of actions) {
    const targets = ['suspend', 'resume', 'retain'].includes(kind)
      ? allocations
      : [state.allocation]

    for (const allocation of targets) {
      const id = `${allocation._id}:${String(revision)}:${kind}`

      pending.push({
        id,
        kind,
        revision,
        ...(allocation._id === state.allocation._id ? {} : { orderId: allocation._id }),
      })
    }
  }

  if (
    previous &&
    previous.status === state.status &&
    ['suspended', 'retained'].includes(state.status)
  ) {
    const previousIds = new Set((previous.allocations ?? []).map(({ _id }) => _id))
    const kind = state.status === 'suspended' ? 'suspend' : 'retain'

    for (const allocation of allocations) {
      if (previousIds.has(allocation._id)) continue
      pending.push({
        id: `${allocation._id}:${String(revision)}:${kind}`,
        kind,
        revision,
        ...(allocation._id === state.allocation._id ? {} : { orderId: allocation._id }),
      })
    }
  }

  return {
    binding: bindingOf(state),
    allocation: structuredClone(state.allocation),
    allocations: structuredClone(allocations),
    cycle: state.cycle,
    status: state.status,
    graceUntil: state.graceUntil,
    review: state.review,
    checkedAt: now,
    revision,
    pending,
    // The next delivery starts after the last one tried, so a new pass keeps every unit's turn.
    ...(previous?.delivery ? { delivery: previous.delivery } : {}),
  }
}
