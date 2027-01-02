// What reading a command can find, and how two findings add up.
import type { Outward } from './outward'

/**
 * `refusal`: what the agent is told when the call is refused without a card. `outward`: the
 * call sends work out or opens a secret, which only a delegated Task asks for.
 */
export type CommandVerdict =
  | { catastrophic: false; risk?: 'reflect'; outward?: Outward; refusal?: string }
  | { catastrophic: true; risk?: never; outward?: never; reason: string; refusal?: string }

export const SAFE: CommandVerdict = { catastrophic: false }
export const REFLECT: CommandVerdict = { catastrophic: false, risk: 'reflect' }

export function verdict(reason: string | null): CommandVerdict {
  return reason ? { catastrophic: true, reason } : SAFE
}

/** Two harmless-in-one-step verdicts as one: a card outranks advice to say it another way. */
export function both(one: CommandVerdict, other: CommandVerdict): CommandVerdict {
  const risk = one.risk ?? other.risk
  const outward = one.outward && !one.outward.advice ? one.outward : (other.outward ?? one.outward)

  return { catastrophic: false, ...(risk && { risk }), ...(outward && { outward }) }
}
