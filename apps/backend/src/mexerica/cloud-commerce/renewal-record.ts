import { isDeepStrictEqual } from 'node:util'

import { bindingOf, stillNeeded } from './renewal-state'

import type { CheckoutRecord, RenewalRecord } from '../cloud-checkout/store'
import type { CloudSubscription, RenewalAction } from './renewal'

/** A pass that found everything as it was: what was read before it still holds. */
function unchanged(previous: RenewalRecord, next: RenewalRecord) {
  const state = ({
    checkedAt: _at,
    revision: _revision,
    delivery: _delivery,
    ...rest
  }: RenewalRecord) => rest

  return isDeepStrictEqual(state(previous), state(next))
}

export function renewalRecord(
  previous: RenewalRecord | undefined,
  state: CloudSubscription,
  actions: RenewalAction[],
  now: Date,
  keepMs: number,
): RenewalRecord {
  const keepUntil =
    state.status === 'retained'
      ? previous?.status === 'retained' && previous.keepUntil
        ? previous.keepUntil
        : new Date(now.getTime() + keepMs)
      : undefined

  if (
    state.status === 'retained' &&
    (!Number.isSafeInteger(keepMs) || keepMs <= 0 || !Number.isFinite(keepUntil?.getTime()))
  )
    throw new RangeError('Invalid keep period')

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
        orderId: allocation._id,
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
        orderId: allocation._id,
      })
    }
  }

  const next: RenewalRecord = {
    binding: bindingOf(state),
    allocation: structuredClone(state.allocation),
    allocations: structuredClone(allocations),
    cycle: state.cycle,
    status: state.status,
    graceUntil: state.graceUntil,
    ...(keepUntil ? { keepUntil } : {}),
    review: state.review,
    checkedAt: now,
    revision,
    pending,
    // The next delivery starts after the last one tried, so a new pass keeps every unit's turn.
    ...(previous?.delivery ? { delivery: previous.delivery } : {}),
  }

  return previous && unchanged(previous, next) ? { ...next, revision: previous.revision } : next
}

/** The subscription ended now: the files stay kept, and every computer is asked to close. */
export function retainedRenewal(sale: CheckoutRecord, now: Date, keepMs: number) {
  const previous = sale.renewal

  if (!previous) throw new Error('Subscription renewal state is missing')
  const revision = previous.revision + 1
  const pending = previous.pending.filter(({ kind }) => kind !== 'retain')

  for (const allocation of previous.allocations) {
    pending.push({
      id: `${allocation._id}:${String(revision)}:retain`,
      kind: 'retain',
      revision,
      orderId: allocation._id,
    })
  }

  return {
    ...previous,
    status: 'retained' as const,
    keepUntil: new Date(now.getTime() + keepMs),
    revision,
    checkedAt: now,
    pending,
  }
}
