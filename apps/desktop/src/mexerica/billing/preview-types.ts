export type PlanKind = 'cloud' | 'cloud_ai'
export type PlanAudience = 'personal' | 'business'
export type PlanInterval = 'month' | 'year'
export type PlanStatus = 'active' | 'grace' | 'ended'
export type PaymentState = 'active' | 'payment_due' | 'suspended' | 'ending'

export type BillingQuote = { amount: number; currency: string }

export type PlanSelection = {
  plan: PlanKind
  audience: PlanAudience
  interval: PlanInterval
  paidSeats: number
}

export type CreditBalances = { monthly: number; purchased: number }

export type PlanSummary = PlanSelection & {
  monthlyCreditsPerSeat: number
  periodStart: string | Date
  periodEnd: string | Date
  keepUntil?: string | Date
  status: PlanStatus
  paymentState: PaymentState
  seatsUsed: number
  credits: CreditBalances
}

export type CreditLevel = 'normal' | 'low' | 'very_low' | 'empty'

export type CreditPack = {
  id: string
  credits: number
  quote: BillingQuote
}

export type MonthlyLimitOption = {
  value: string
  quote: BillingQuote
}
