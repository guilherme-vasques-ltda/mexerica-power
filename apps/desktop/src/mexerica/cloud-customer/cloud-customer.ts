import { queryOptions } from '@tanstack/react-query'

import type {
  CloudCustomerAnswer,
  CloudCustomerNotifyResult,
  CloudCustomerOffer,
  CloudCustomerPurchase,
  CloudCustomerReserveRequest,
  CloudCustomerReserveResult,
  CloudCustomerSelection,
  CloudCustomerSubscriptionStatus,
} from '../../../shared/mexerica/cloud-customer.ts'

export type CloudCustomerTransport = {
  read: (teamId: string, selection?: CloudCustomerSelection) => Promise<CloudCustomerAnswer>
  reserve: (
    teamId: string,
    request: CloudCustomerReserveRequest,
  ) => Promise<CloudCustomerReserveResult>
  notifyMe: (teamId: string) => Promise<CloudCustomerNotifyResult>
  removeNotification: (teamId: string) => Promise<CloudCustomerNotifyResult>
}

export type CloudDisplayStatus =
  | 'waiting_payment'
  | 'confirming'
  | 'preparing'
  | 'ready'
  | 'payment_due'
  | 'suspended'
  | 'ending'
  | 'ended'
  | 'refunded'

export type CloudReservationAttempt = {
  key: string
  selection: CloudCustomerSelection
  offer: CloudCustomerOffer
}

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
  if (!answer) return null
  const purchase =
    answer.kind === 'offer' || answer.kind === 'subscription' ? answer.purchase : undefined
  const step = purchase?.step

  if (
    step === 'waiting_payment' ||
    step === 'confirming' ||
    step === 'preparing' ||
    step === 'ready'
  )
    return step
  if (step === 'needs_support') return 'suspended'
  if (answer.kind !== 'subscription') return null

  return subscriptionDisplayStatus(answer.status)
}

function subscriptionDisplayStatus(status: CloudCustomerSubscriptionStatus): CloudDisplayStatus {
  switch (status) {
    case 'awaitingPayment':
      return 'waiting_payment'
    case 'confirmingPayment':
      return 'confirming'
    case 'preparing':
    case 'active':
      return status === 'active' ? 'ready' : 'preparing'
    case 'blocked':
    case 'suspended':
      return 'suspended'
    case 'renewalDue':
    case 'payment_due':
      return 'payment_due'
    case 'ending':
      return 'ending'
    case 'ended':
      return 'ended'
    case 'refunded':
      return 'refunded'
  }
}

export function shouldPollCloudCustomer(answer: CloudCustomerAnswer | undefined): boolean {
  const purchase =
    answer?.kind === 'offer' || answer?.kind === 'subscription' ? answer.purchase : undefined
  const step = purchase?.step

  if (step === 'waiting_payment' || step === 'confirming' || step === 'preparing') return true
  if (answer?.kind !== 'subscription') return false

  return ['awaitingPayment', 'confirmingPayment', 'preparing'].includes(answer.status)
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
    !isSelectedCloudOffer(answer.offer, selection) ||
    !sameCloudOffer(offer, answer.offer)
  )
    return { kind: 'changed', answer }

  const result = await transport.reserve(teamId, cloudReserveRequest(selection, offer, attemptKey))

  return { kind: 'reserved', answer, result }
}

export function cloudComputerCount(offer: CloudCustomerOffer): number {
  return Number.isSafeInteger(offer.units) && offer.units! > 0 ? offer.units! : 1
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
