export type CloudCustomerAudience = 'personal' | 'business'
export type CloudCustomerInterval = 'month' | 'year'

export type CloudCustomerSelection = {
  audience: CloudCustomerAudience
  people: number
  interval: CloudCustomerInterval
}

export type CloudCustomerOffer = {
  revision: string
  currency: string
  amountMinor: number
  audience?: CloudCustomerAudience
  people?: number
  units?: number
  maxPeople?: number
  interval?: CloudCustomerInterval
  simulated?: boolean
  region?: string
  vcpus?: number
  memoryGiB?: number
}

export type CloudCustomerPurchase = {
  step: 'waiting_payment' | 'confirming' | 'preparing' | 'ready' | 'needs_support'
  paymentUrl?: string
}

export type CloudCustomerSubscriptionStatus =
  | 'awaitingPayment'
  | 'confirmingPayment'
  | 'preparing'
  | 'active'
  | 'blocked'
  | 'renewalDue'
  | 'ending'
  | 'ended'
  | 'payment_due'
  | 'suspended'
  | 'refunded'

export type CloudCustomerAnswer =
  | { kind: 'hidden' }
  | { kind: 'unavailable'; reason: 'permission' | 'region' | 'ai' | 'stock' | 'offer' }
  | { kind: 'offer'; offer: CloudCustomerOffer; purchase?: CloudCustomerPurchase }
  | {
      kind: 'subscription'
      status: CloudCustomerSubscriptionStatus
      periodEnd?: string
      keepUntil?: string
      purchase?: CloudCustomerPurchase
    }

export type CloudCustomerReserveRequest = CloudCustomerSelection & {
  attemptKey: string
  returnTo: 'desktop'
  revision: string
  currency: string
  amountMinor: number
  units: number
}

export type CloudCustomerReserveResult = { purchase: CloudCustomerPurchase }
export type CloudCustomerNotifyResult = {
  subscribed: boolean
  created?: boolean
  removed?: boolean
}
