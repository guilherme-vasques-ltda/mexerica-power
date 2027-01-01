import { queryOptions } from '@tanstack/react-query'

import type {
  CloudCustomerAnswer,
  CloudCustomerNotifyResult,
  CloudCustomerOffer,
  CloudCustomerPurchase,
  CloudCustomerReserveRequest,
  CloudCustomerReserveResult,
  CloudCustomerResumeRequest,
  CloudCustomerResumeResult,
  CloudCustomerSelection,
  CloudCustomerSubscriptionStatus,
} from '../../../shared/mexerica/cloud-customer.ts'

export type CloudCustomerTransport = {
  read: (teamId: string, selection?: CloudCustomerSelection) => Promise<CloudCustomerAnswer>
  reserve: (
    teamId: string,
    request: CloudCustomerReserveRequest,
  ) => Promise<CloudCustomerReserveResult>
  resume: (
    teamId: string,
    request: CloudCustomerResumeRequest,
  ) => Promise<CloudCustomerResumeResult>
  notifyMe: (teamId: string) => Promise<CloudCustomerNotifyResult>
  removeNotification: (teamId: string) => Promise<CloudCustomerNotifyResult>
}

export type CloudDisplayStatus =
  | 'waiting_payment'
  | 'confirming'
  | 'preparing'
  | 'connecting'
  | 'ready'
  | 'payment_late'
  | 'suspended'
  | 'needs_support'
  | 'ending'
  | 'ended'
  | 'refund_requested'
  | 'refunded'

export type CloudReservationAttempt = {
  key: string
  selection: CloudCustomerSelection
  offer: CloudCustomerOffer
}

export type CloudResumeAttempt = { key: string; offer: CloudCustomerOffer }

export const CLOUD_CUSTOMER_POLL_MS = 3_000

export const cloudCustomerKeys = {
  read: (teamId: string) => ['team', teamId, 'mexerica-cloud'] as const,
  offer: (teamId: string, selection: CloudCustomerSelection) =>
    ['team', teamId, 'mexerica-cloud', 'offer', selection] as const,
}

export function cloudCustomerQueryOptions(transport: CloudCustomerTransport, teamId: string) {
  return queryOptions({
    queryKey: cloudCustomerKeys.read(teamId),
    queryFn: () => transport.read(teamId),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchInterval: (query) =>
      shouldPollCloudCustomer(query.state.data) ? CLOUD_CUSTOMER_POLL_MS : false,
    refetchIntervalInBackground: false,
  })
}

export function cloudCustomerOfferQueryOptions(
  transport: CloudCustomerTransport,
  teamId: string,
  selection: CloudCustomerSelection,
) {
  return queryOptions({
    queryKey: cloudCustomerKeys.offer(teamId, selection),
    queryFn: () => transport.read(teamId, selection),
    staleTime: 0,
    refetchOnMount: 'always',
  })
}

export function cloudCustomerVisible(answer: CloudCustomerAnswer | undefined): boolean {
  return Boolean(answer && answer.kind !== 'hidden')
}

export function cloudDisplayStatus(
  answer: CloudCustomerAnswer | undefined,
): CloudDisplayStatus | null {
  if (!answer || answer.kind === 'hidden') return null
  if (answer.refund?.status === 'requested') return 'refund_requested'
  if (answer.refund?.status === 'refunded') return 'refunded'
  if (answer.kind === 'subscription' && answer.status === 'blocked') return 'needs_support'
  if (answer.kind === 'subscription' && answer.status === 'renewalDue')
    return answer.suspended ? 'suspended' : 'payment_late'

  const step = answer.purchase?.step

  if (step === 'needs_support') return 'needs_support'
  if (step === 'waiting_payment' || step === 'confirming' || step === 'ready') return step
  if (step === 'preparing')
    return answer.kind === 'subscription' && answer.status === 'active' ? 'connecting' : 'preparing'
  if (answer.kind !== 'subscription') return null

  return subscriptionDisplayStatus(answer.status, answer.suspended)
}

function subscriptionDisplayStatus(
  status: CloudCustomerSubscriptionStatus,
  suspended?: true,
): CloudDisplayStatus {
  switch (status) {
    case 'awaitingPayment':
      return 'waiting_payment'
    case 'confirmingPayment':
      return 'confirming'
    case 'preparing':
      return 'preparing'
    case 'active':
      return 'ready'
    case 'blocked':
      return 'needs_support'
    case 'renewalDue':
      return suspended ? 'suspended' : 'payment_late'
    case 'ending':
      return 'ending'
    case 'ended':
      return 'ended'
  }
}

export function shouldPollCloudCustomer(answer: CloudCustomerAnswer | undefined): boolean {
  if (!answer || answer.kind === 'hidden') return false
  const step = answer.purchase?.step

  if (step === 'waiting_payment' || step === 'confirming' || step === 'preparing') return true

  return (
    answer.kind === 'subscription' &&
    ['awaitingPayment', 'confirmingPayment', 'preparing'].includes(answer.status)
  )
}

export function sameCloudOffer(a: CloudCustomerOffer, b: CloudCustomerOffer): boolean {
  return (
    a.revision === b.revision &&
    a.currency === b.currency &&
    a.amountMinor === b.amountMinor &&
    a.units === b.units
  )
}

export function isSelectedCloudOffer(
  offer: CloudCustomerOffer,
  selection: CloudCustomerSelection,
): boolean {
  if (
    offer.audience !== selection.audience ||
    offer.people !== selection.people ||
    !Number.isSafeInteger(offer.units) ||
    (selection.audience === 'personal' && selection.people !== 1)
  )
    return false

  return (
    selection.audience === 'personal' ||
    (Number.isSafeInteger(offer.maxPeople) && offer.maxPeople! >= selection.people)
  )
}

export function cloudReserveRequest(
  selection: CloudCustomerSelection,
  offer: CloudCustomerOffer,
  attemptKey: string,
): CloudCustomerReserveRequest {
  if (!isSelectedCloudOffer(offer, selection)) throw new Error('A selected cloud offer is required')

  return {
    ...selection,
    attemptKey,
    returnTo: 'desktop',
    revision: offer.revision,
    currency: offer.currency,
    amountMinor: offer.amountMinor,
    units: offer.units!,
  }
}

export function cloudResumeRequest(
  offer: CloudCustomerOffer,
  attemptKey: string,
): CloudCustomerResumeRequest {
  if (
    !Number.isSafeInteger(offer.amountMinor) ||
    !Number.isSafeInteger(offer.units) ||
    !offer.units
  )
    throw new Error('A reviewed resume offer is required')

  return {
    attemptKey,
    returnTo: 'desktop',
    revision: offer.revision,
    currency: offer.currency,
    amountMinor: offer.amountMinor,
    units: offer.units,
  }
}

export function cloudReservationAttempt(
  previous: CloudReservationAttempt | null,
  selection: CloudCustomerSelection,
  offer: CloudCustomerOffer,
  createKey: () => string,
): CloudReservationAttempt {
  if (
    previous &&
    previous.selection.audience === selection.audience &&
    previous.selection.people === selection.people &&
    previous.selection.interval === selection.interval &&
    sameCloudOffer(previous.offer, offer)
  )
    return previous

  return { key: createKey(), selection, offer }
}

export function cloudResumeAttempt(
  previous: CloudResumeAttempt | null,
  offer: CloudCustomerOffer,
  createKey: () => string,
): CloudResumeAttempt {
  return previous && sameCloudOffer(previous.offer, offer) ? previous : { key: createKey(), offer }
}

export type ReviewCloudOfferResult =
  | { kind: 'changed'; answer: CloudCustomerAnswer }
  | { kind: 'reserved'; answer: CloudCustomerAnswer; result: CloudCustomerReserveResult }

export async function reviewAndReserveCloudOffer(
  transport: CloudCustomerTransport,
  teamId: string,
  selection: CloudCustomerSelection,
  offer: CloudCustomerOffer,
  attemptKey: string,
): Promise<ReviewCloudOfferResult> {
  const answer = await transport.read(teamId, selection)

  if (
    answer.kind !== 'offer' ||
    answer.purchase ||
    answer.refund?.status === 'requested' ||
    !isSelectedCloudOffer(answer.offer, selection) ||
    !sameCloudOffer(offer, answer.offer)
  )
    return { kind: 'changed', answer }

  const result = await transport.reserve(teamId, cloudReserveRequest(selection, offer, attemptKey))

  return { kind: 'reserved', answer, result }
}

export type ReviewCloudResumeResult =
  | { kind: 'changed'; answer: CloudCustomerAnswer }
  | { kind: 'resumed'; answer: CloudCustomerAnswer; result: CloudCustomerResumeResult }

export async function reviewAndResumeCloudOffer(
  transport: CloudCustomerTransport,
  teamId: string,
  offer: CloudCustomerOffer,
  attemptKey: string,
): Promise<ReviewCloudResumeResult> {
  const answer = await transport.read(teamId)

  if (answer.kind === 'hidden' || !answer.resumeOffer || !sameCloudOffer(offer, answer.resumeOffer))
    return { kind: 'changed', answer }

  const result = await transport.resume(teamId, cloudResumeRequest(offer, attemptKey))

  return { kind: 'resumed', answer, result }
}

export function cloudComputerCount(units: number | undefined): number {
  return Number.isSafeInteger(units) && units! > 0 ? units! : 1
}

export function purchaseIsInProgress(purchase: CloudCustomerPurchase | undefined): boolean {
  return Boolean(
    purchase &&
    (purchase.step === 'waiting_payment' ||
      purchase.step === 'confirming' ||
      purchase.step === 'preparing' ||
      purchase.step === 'needs_support'),
  )
}
