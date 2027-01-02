import { expect, test } from 'bun:test'

import { renewalRecord } from './renewal-record'

import type { CloudSubscription } from './renewal'

const day = 86_400_000
const at = (days: number) => new Date(Date.UTC(2024, 0, 1) + days * day)
const allocation = {
  _id: 'purchase',
  teamId: 'team',
  userId: 'owner',
  machineId: 'machine',
  generation: 1,
  deviceId: 'device',
  quote: {
    offerId: 'box',
    version: 1,
    billingCountry: 'ZZ',
    currency: 'xxx',
    amountMinor: 1,
    interval: 'month' as const,
    planId: 'plan',
    priceId: 'price',
  },
}
const active: CloudSubscription = {
  allocation,
  stripeCustomerId: 'customer',
  cycle: { subscriptionId: 'sub', invoiceId: 'first', periodStart: at(0), periodEnd: at(30) },
  graceUntil: at(32),
  status: 'active',
  review: false,
}

test('the revision counts changes, not the passes that found none', () => {
  const first = renewalRecord(undefined, active, [], at(1), day)
  const same = renewalRecord(first, active, [], at(2), day)

  expect(first.revision).toBe(1)
  expect(same).toEqual({ ...first, checkedAt: at(2) })

  const late = { ...active, status: 'grace' as const }
  const due = renewalRecord(same, late, ['notify_due'], at(31), day)

  expect(due.revision).toBe(2)
  expect(due.pending.map(({ kind, revision }) => [kind, revision])).toEqual([['notify_due', 2]])
  // The notice still waits: the next pass keeps it, and its number.
  expect(renewalRecord(due, late, [], at(31), day)).toEqual(due)

  const renewed = {
    ...active,
    cycle: { ...active.cycle, invoiceId: 'second', periodStart: at(30), periodEnd: at(60) },
  }

  expect(renewalRecord(due, renewed, [], at(31), day)).toMatchObject({ revision: 3, pending: [] })
  expect(renewalRecord(first, { ...active, review: true }, ['review'], at(2), day).revision).toBe(2)
})
