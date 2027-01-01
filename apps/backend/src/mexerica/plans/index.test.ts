import { describe, expect, test } from 'bun:test'

import { canAddMember, entitlement, seatsUsed, spendOrder } from './index'

import type { PlanMember, PlanReading } from './index'

const testReading = (overrides: Partial<PlanReading> = {}): PlanReading => ({
  plan: 'cloud',
  audience: 'business',
  interval: 'month',
  paidSeats: 3,
  monthlyCreditsPerSeat: 17,
  periodStart: new Date('2030-01-01T00:00:00.000Z'),
  periodEnd: new Date('2030-02-01T00:00:00.000Z'),
  status: 'active',
  confirmedAt: new Date('2030-01-02T00:00:00.000Z'),
  ...overrides,
})

describe('plan reading', () => {
  test('absence is free use, not an error', () => {
    expect(entitlement(null, new Date('2030-01-01T00:00:00.000Z'), Number.NaN)).toBe('none')
    expect(canAddMember(null, [{}, {}, {}, {}])).toEqual({ allowed: true })
  })

  test('period start is inclusive and period end is exclusive', () => {
    const reading = testReading()

    expect(entitlement(reading, new Date('2029-12-31T23:59:59.999Z'), 5_000)).toBe('none')
    expect(entitlement(reading, reading.periodStart, 5_000)).toBe('active')
    expect(entitlement(reading, reading.periodEnd, 5_000)).toBe('grace')
  })

  test('grace starts at period end and ends exclusively', () => {
    const reading = testReading()
    const graceEnd = new Date(reading.periodEnd.getTime() + 5_000)

    expect(entitlement(reading, reading.periodEnd, 5_000)).toBe('grace')
    expect(entitlement(reading, new Date(graceEnd.getTime() - 1), 5_000)).toBe('grace')
    expect(entitlement(reading, graceEnd, 5_000)).toBe('ended')
    expect(entitlement(testReading({ status: 'grace' }), new Date(graceEnd.getTime()), 5_000)).toBe(
      'ended',
    )
  })

  test('an ended reading has no entitlement', () => {
    expect(
      entitlement(testReading({ status: 'ended' }), new Date('2030-01-10T00:00:00.000Z'), 5_000),
    ).toBe('ended')
  })
})

describe('member seats', () => {
  test('counts only members without a removal timestamp', () => {
    const members: PlanMember[] = [{}, { deletedAt: null }, { deletedAt: new Date() }]

    expect(seatsUsed(members)).toBe(2)
    expect(canAddMember(testReading({ paidSeats: 3 }), members)).toEqual({ allowed: true })
  })

  test('refuses additions at capacity and above without removing existing members', () => {
    const full: PlanMember[] = [{}, {}, {}]
    const overfull: PlanMember[] = [{}, {}, {}, {}]

    expect(canAddMember(testReading({ paidSeats: 3 }), full)).toEqual({
      allowed: false,
      reason: 'seats_full',
    })
    expect(canAddMember(testReading({ paidSeats: 3 }), overfull)).toEqual({
      allowed: false,
      reason: 'seats_full',
    })
    expect(seatsUsed(overfull)).toBe(4)
  })

  test('refuses invalid seat and credit limits with a reason', () => {
    expect(canAddMember(testReading({ paidSeats: 0 }), [])).toEqual({
      allowed: false,
      reason: 'invalid_plan',
    })
    expect(canAddMember(testReading({ paidSeats: 1.5 }), [])).toEqual({
      allowed: false,
      reason: 'invalid_plan',
    })
    expect(canAddMember(testReading({ monthlyCreditsPerSeat: -1 }), [])).toEqual({
      allowed: false,
      reason: 'invalid_plan',
    })
  })
})

describe('credit spend order', () => {
  test('uses monthly credits before purchased credits and preserves the remainder', () => {
    expect(spendOrder({ monthly: 7, purchased: 11, requested: 10 })).toEqual({
      ok: true,
      monthlySpent: 7,
      purchasedSpent: 3,
      monthlyRemaining: 0,
      purchasedRemaining: 8,
      shortfall: 0,
    })
  })

  test('reports shortfall without allowing a negative balance', () => {
    const result = spendOrder({ monthly: 4, purchased: 6, requested: 13 })

    expect(result).toEqual({
      ok: true,
      monthlySpent: 4,
      purchasedSpent: 6,
      monthlyRemaining: 0,
      purchasedRemaining: 0,
      shortfall: 3,
    })
    if (result.ok)
      expect(result.monthlyRemaining + result.purchasedRemaining).toBeGreaterThanOrEqual(0)
  })

  test('refuses invalid credit values', () => {
    expect(spendOrder({ monthly: -1, purchased: 4, requested: 2 })).toEqual({
      ok: false,
      reason: 'invalid_credits',
    })
    expect(spendOrder({ monthly: 1, purchased: Number.POSITIVE_INFINITY, requested: 2 })).toEqual({
      ok: false,
      reason: 'invalid_credits',
    })
  })
})
