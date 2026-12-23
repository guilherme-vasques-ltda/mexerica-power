import { bool } from './env'

/** Tells a person when their day's use is far above their own normal (MEP-1775). */
export function mexericaUsageSpikeEnabled(): boolean {
  return bool('MEXERICA_USAGE_SPIKE', true)
}

/** The rule. A first setting, not measured on real use yet. */
export const USAGE_SPIKE_RULE = {
  /** Days before today that make the normal; only the ones with use count. */
  days: 7,
  minDaysUsed: 3,
  factor: 3,
  /** Below these, a day is too small to be worth a notice, whatever the multiple. */
  floorUsd: 5,
  floorTokens: 5_000_000,
}

/** A person's use in one team is compared at most this often. */
export const USAGE_SPIKE_EVERY_MS = 10 * 60_000
