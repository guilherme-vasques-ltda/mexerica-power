import assert from 'node:assert/strict'
import test from 'node:test'

import {
  CLOUD_CUSTOMER_POLL_MS,
  cloudComputerCount,
  cloudCustomerVisible,
  cloudDisplayStatus,
  cloudReservationAttempt,
  cloudReserveRequest,
  cloudResumeAttempt,
  cloudResumeRequest,
  isSelectedCloudOffer,
  reviewAndReserveCloudOffer,
  reviewAndResumeCloudOffer,
  sameCloudOffer,
  shouldPollCloudCustomer,
} from './cloud-customer.ts'

import type {
  CloudCustomerAnswer,
  CloudCustomerOffer,
  CloudCustomerSelection,
} from '../../../shared/mexerica/cloud-customer.ts'
import type { CloudCustomerTransport } from './cloud-customer.ts'

const selection: CloudCustomerSelection = { audience: 'business', people: 3, interval: 'year' }
const offer: CloudCustomerOffer = {
  revision: 'revision-a',
  currency: 'BRL',
  amountMinor: 12345,
  audience: 'business',
  people: 3,
  units: 2,
  maxPeople: 8,
  interval: 'year',
}

function client(read: CloudCustomerAnswer): CloudCustomerTransport {
  return {
    read: async () => read,
    reserve: async () => ({ purchase: { step: 'waiting_payment' } }),
    resume: async () => ({ purchase: { step: 'waiting_payment' } }),
    notifyMe: async () => ({ subscribed: true }),
    removeNotification: async () => ({ subscribed: false }),
  }
}

test('every server answer has an explicit visibility and plain status', () => {
  assert.equal(cloudCustomerVisible(undefined), false)
  assert.equal(cloudCustomerVisible({ kind: 'hidden' }), false)
  assert.equal(cloudDisplayStatus({ kind: 'hidden' }), null)

  for (const reason of ['permission', 'region', 'ai', 'stock', 'offer'] as const)
    assert.equal(cloudCustomerVisible({ kind: 'unavailable', reason }), true)

  assert.equal(cloudCustomerVisible({ kind: 'offer', offer }), true)
  assert.equal(cloudDisplayStatus({ kind: 'offer', offer }), null)

  const subscriptionStatuses = {
    awaitingPayment: 'waiting_payment',
    confirmingPayment: 'confirming',
    preparing: 'preparing',
    active: 'ready',
    blocked: 'needs_support',
    renewalDue: 'payment_late',
    ending: 'ending',
    ended: 'ended',
  } as const

  for (const [status, display] of Object.entries(subscriptionStatuses)) {
    assert.equal(
      cloudDisplayStatus({
        kind: 'subscription',
        status: status as keyof typeof subscriptionStatuses,
      }),
      display,
    )
  }

  assert.equal(
    cloudDisplayStatus({ kind: 'subscription', status: 'renewalDue', suspended: true }),
    'suspended',
  )
  assert.equal(
    cloudDisplayStatus({
      kind: 'subscription',
      status: 'renewalDue',
      purchase: { step: 'waiting_payment', paymentUrl: 'https://pay.invalid' },
    }),
    'payment_late',
  )
  assert.equal(
    cloudDisplayStatus({ kind: 'subscription', status: 'active', purchase: { step: 'preparing' } }),
    'connecting',
  )
  assert.equal(
    cloudDisplayStatus({
      kind: 'subscription',
      status: 'blocked',
      purchase: { step: 'needs_support' },
      refund: { status: 'requested', at: '2099-06-01T12:00:00.000Z' },
    }),
    'refund_requested',
  )
  assert.equal(
    cloudDisplayStatus({
      kind: 'offer',
      offer,
      refund: { status: 'refunded', at: '2099-06-01T12:00:00.000Z' },
    }),
    'refunded',
  )

  for (const step of ['waiting_payment', 'confirming', 'preparing', 'ready'] as const)
    assert.equal(cloudDisplayStatus({ kind: 'offer', offer, purchase: { step } }), step)

  assert.equal(
    cloudDisplayStatus({ kind: 'offer', offer, purchase: { step: 'needs_support' } }),
    'needs_support',
  )
})

test('selected offers require bounded business people and report included computers', () => {
  assert.equal(isSelectedCloudOffer(offer, selection), true)
  assert.equal(cloudComputerCount(offer.units), 2)
  assert.equal(isSelectedCloudOffer({ ...offer, maxPeople: undefined }, selection), false)
  assert.equal(isSelectedCloudOffer({ ...offer, maxPeople: 2 }, selection), false)
  assert.equal(isSelectedCloudOffer({ ...offer, people: 2 }, selection), false)
  assert.equal(
    isSelectedCloudOffer(
      { ...offer, audience: 'personal', people: 1 },
      { audience: 'personal', people: 2, interval: 'month' },
    ),
    false,
  )
})

test('reserve sends the exact values that were shown for the selected offer', () => {
  assert.deepEqual(cloudReserveRequest(selection, offer, 'same-attempt'), {
    ...selection,
    attemptKey: 'same-attempt',
    returnTo: 'desktop',
    revision: 'revision-a',
    currency: 'BRL',
    amountMinor: 12345,
    units: 2,
  })
})

test('the attempt key survives a retry and changes with a new offer', () => {
  let count = 0
  const createKey = () => `generated-${String(++count)}`
  const first = cloudReservationAttempt(null, selection, offer, createKey)

  assert.equal(cloudReservationAttempt(first, selection, offer, createKey).key, first.key)
  assert.notEqual(
    cloudReservationAttempt(first, selection, { ...offer, revision: 'revision-b' }, createKey).key,
    first.key,
  )
})

test('confirmation refreshes the offer and does not reserve a changed or sold-out machine', async () => {
  let reserveCount = 0
  const changed = client({ kind: 'offer', offer: { ...offer, revision: 'revision-b' } })

  changed.reserve = async () => {
    reserveCount++

    return { purchase: { step: 'waiting_payment' } }
  }
  const changedResult = await reviewAndReserveCloudOffer(
    changed,
    'team',
    selection,
    offer,
    'attempt',
  )

  assert.equal(changedResult.kind, 'changed')
  assert.equal(reserveCount, 0)

  const soldOut = client({ kind: 'unavailable', reason: 'stock' })

  soldOut.reserve = changed.reserve
  const soldOutResult = await reviewAndReserveCloudOffer(
    soldOut,
    'team',
    selection,
    offer,
    'attempt',
  )

  assert.equal(soldOutResult.kind, 'changed')
  assert.equal(reserveCount, 0)
})

test('a matching offer is reserved and follow-up polling stops when ready', async () => {
  let received: unknown
  const transport = client({ kind: 'offer', offer })

  transport.reserve = async (_teamId, request) => {
    received = request

    return { purchase: { step: 'waiting_payment', paymentUrl: 'https://pay.invalid' } }
  }
  const result = await reviewAndReserveCloudOffer(transport, 'team', selection, offer, 'attempt')

  assert.equal(result.kind, 'reserved')
  assert.deepEqual(received, cloudReserveRequest(selection, offer, 'attempt'))
  assert.equal(
    shouldPollCloudCustomer({ kind: 'offer', offer, purchase: { step: 'waiting_payment' } }),
    true,
  )
  assert.equal(CLOUD_CUSTOMER_POLL_MS, 3000)
  assert.equal(
    shouldPollCloudCustomer({ kind: 'offer', offer, purchase: { step: 'ready' } }),
    false,
  )
  assert.equal(shouldPollCloudCustomer({ kind: 'subscription', status: 'ended' }), false)
  assert.equal(sameCloudOffer(offer, { ...offer, amountMinor: 76543 }), false)
})

test('resume sends only the reviewed fields and keeps the attempt key for a same-quote retry', () => {
  const request = cloudResumeRequest(offer, 'resume-attempt')

  assert.deepEqual(Object.keys(request).sort(), [
    'amountMinor',
    'attemptKey',
    'currency',
    'returnTo',
    'revision',
    'units',
  ])
  assert.deepEqual(request, {
    attemptKey: 'resume-attempt',
    returnTo: 'desktop',
    revision: offer.revision,
    currency: offer.currency,
    amountMinor: offer.amountMinor,
    units: offer.units,
  })
  let count = 0
  const createKey = () => `resume-${String(++count)}`
  const first = cloudResumeAttempt(null, offer, createKey)

  assert.equal(cloudResumeAttempt(first, offer, createKey).key, first.key)
  assert.notEqual(
    cloudResumeAttempt(first, { ...offer, revision: 'revision-b' }, createKey).key,
    first.key,
  )
})

test('resume rereads the offer and does not post after quote_changed', async () => {
  let resumeCount = 0
  const transport = client({
    kind: 'subscription',
    status: 'ended',
    keepUntil: '2099-06-16T12:00:00.000Z',
    resumeOffer: { ...offer, revision: 'revision-b' },
  })

  transport.resume = async () => {
    resumeCount++

    return { purchase: { step: 'waiting_payment' } }
  }
  const result = await reviewAndResumeCloudOffer(transport, 'team', offer, 'attempt')

  assert.equal(result.kind, 'changed')
  assert.equal(resumeCount, 0)
})
