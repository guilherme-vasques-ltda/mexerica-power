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

export type CloudCustomerPlan = {
  audience: CloudCustomerAudience
  people: number
  interval: CloudCustomerInterval
  units: number
  currency?: string
  amountMinor?: number
}

export type CloudCustomerPurchase = {
  step: 'waiting_payment' | 'confirming' | 'preparing' | 'ready' | 'needs_support'
  paymentUrl?: string
}

export type CloudCustomerExtras = {
  plan?: CloudCustomerPlan
  computers?: { deviceId: string }[]
  refund?: { status: 'requested' | 'refunded'; at: string }
  notifyMe?: true
  purchase?: CloudCustomerPurchase
  resumeOffer?: CloudCustomerOffer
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

export type CloudCustomerAnswer =
  | { kind: 'hidden' }
  | ({
      kind: 'unavailable'
      reason: 'permission' | 'region' | 'ai' | 'stock' | 'offer'
    } & CloudCustomerExtras)
  | ({ kind: 'offer'; offer: CloudCustomerOffer } & CloudCustomerExtras)
  | ({
      kind: 'subscription'
      status: CloudCustomerSubscriptionStatus
      periodEnd?: string
      graceUntil?: string
      suspended?: true
      keepUntil?: string
    } & CloudCustomerExtras)

export type CloudCustomerReserveRequest = CloudCustomerSelection & {
  attemptKey: string
  returnTo: 'desktop'
  revision: string
  currency: string
  amountMinor: number
  units: number
}

export type CloudCustomerResumeRequest = {
  attemptKey: string
  returnTo: 'desktop'
  revision: string
  currency: string
  amountMinor: number
  units: number
}

export type CloudCustomerReserveResult = { purchase: CloudCustomerPurchase }
export type CloudCustomerResumeResult = { purchase: CloudCustomerPurchase }
export type CloudCustomerNotifyResult = {
  subscribed: boolean
  created?: boolean
  removed?: boolean
}
