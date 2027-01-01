export type PlanAudience = 'personal' | 'business'
export type PlanSelection = { audience: PlanAudience; people: number }

export type PlanReading = {
  plan: 'cloud' | 'cloud_ai'
  audience: PlanAudience
  interval: 'month' | 'year'
  paidSeats: number
  monthlyCreditsPerSeat: number
  periodStart: Date
  periodEnd: Date
  status: 'active' | 'grace' | 'ended'
  confirmedAt: Date
}

export type PlanMember = { deletedAt?: Date | null }

export type MemberDecision =
  { allowed: true } | { allowed: false; reason: 'invalid_plan' | 'plan_inactive' | 'seats_full' }

export type CreditBalances = {
  monthly: number
  purchased: number
  requested: number
}

export type SpendOrder =
  | {
      ok: true
      monthlySpent: number
      purchasedSpent: number
      monthlyRemaining: number
      purchasedRemaining: number
      shortfall: number
    }
  | { ok: false; reason: 'invalid_credits' }

const nonNegativeSafeInteger = (value: number) => Number.isSafeInteger(value) && value >= 0

export function seatsUsed(members: readonly PlanMember[]): number {
  return members.filter((member) => member.deletedAt == null).length
}

export function canAddMember(
  reading: PlanReading | null,
  members: readonly PlanMember[],
): MemberDecision {
  if (!reading) return { allowed: true }
  if (
    !Number.isSafeInteger(reading.paidSeats) ||
    reading.paidSeats < 1 ||
    !nonNegativeSafeInteger(reading.monthlyCreditsPerSeat)
  )
    return { allowed: false, reason: 'invalid_plan' }
  if (reading.status !== 'active') return { allowed: false, reason: 'plan_inactive' }
  if (seatsUsed(members) >= reading.paidSeats) return { allowed: false, reason: 'seats_full' }

  return { allowed: true }
}

export function entitlement(
  reading: PlanReading | null,
  now: Date,
  graceMs: number,
): 'none' | 'active' | 'grace' | 'ended' {
  if (!reading) return 'none'

  const start = reading.periodStart.getTime()
  const end = reading.periodEnd.getTime()
  const current = now.getTime()
  const graceEnd = end + graceMs

  if (
    !Number.isSafeInteger(graceMs) ||
    graceMs < 0 ||
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    !Number.isFinite(current) ||
    !Number.isFinite(graceEnd) ||
    start >= end
  )
    throw new RangeError('Invalid plan period or grace window')

  if (current < start) return 'none'
  if (reading.status === 'ended') return 'ended'
  if (current < end) return reading.status === 'grace' ? 'grace' : 'active'

  return current < graceEnd ? 'grace' : 'ended'
}

export function spendOrder(balances: CreditBalances): SpendOrder {
  const { monthly, purchased, requested } = balances

  if (
    !nonNegativeSafeInteger(monthly) ||
    !nonNegativeSafeInteger(purchased) ||
    !nonNegativeSafeInteger(requested) ||
    !Number.isSafeInteger(monthly + purchased)
  )
    return { ok: false, reason: 'invalid_credits' }

  const monthlySpent = Math.min(monthly, requested)
  const remainingRequest = requested - monthlySpent
  const purchasedSpent = Math.min(purchased, remainingRequest)

  return {
    ok: true,
    monthlySpent,
    purchasedSpent,
    monthlyRemaining: monthly - monthlySpent,
    purchasedRemaining: purchased - purchasedSpent,
    shortfall: remainingRequest - purchasedSpent,
  }
}
