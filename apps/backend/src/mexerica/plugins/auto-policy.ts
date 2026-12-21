// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Sending a plan without the card, by the rule its connection owner set (MEP-1421).
import { z } from 'zod'

import type { Provider, Target } from './adapter'
import type { BotAudience } from './audience'
import type { Grant } from './contract'

/**
 * Services whose spend on one task can be read: Devin enforces the connection's ACU limit itself;
 * the others are read by the worker, which interrupts the task once it passes the cap. A service
 * not listed here has no verifiable spend, so it never sends without the card.
 */
export const spendUnits = {
  devin: 'acu',
  capy: 'credits',
} as const satisfies Partial<Record<Provider, string>>
export type SpendUnit = (typeof spendUnits)[keyof typeof spendUnits]
export const spendUnit = (provider: Provider): SpendUnit | undefined =>
  Object.hasOwn(spendUnits, provider) ? spendUnits[provider as keyof typeof spendUnits] : undefined

/** What the server announces: each service that may send without the card, and its unit. */
export const spendUnitsOf = (providers: readonly Provider[]) =>
  Object.fromEntries(
    providers.flatMap((p) => {
      const unit = spendUnit(p)

      return unit ? [[p, unit]] : []
    }),
  ) as Partial<Record<Provider, SpendUnit>>

export const autoRule = z
  .object({
    maxSteps: z.number().int().min(1).max(6),
    maxPerDay: z.number().int().min(1).max(50),
    spendLimit: z.number().finite().positive().max(100_000).optional(),
  })
  .strict()
export type AutoRule = z.infer<typeof autoRule>

/** The cap one task may spend, or none when the service cannot be held to one. */
export function spendCap(target: Target, rule: AutoRule): number | undefined {
  const unit = spendUnit(target.provider)

  if (!unit) return undefined
  if (unit === 'acu') return target.acuLimit

  return rule.spendLimit
}

/** Who is behind the turn that proposed the plan. Anything not told counts as nobody. */
export type AutoTurn = {
  person: boolean
  wake: boolean
  voice: boolean
  external: boolean
  audience: BotAudience
  readOverview: boolean
  /** The turn read text it cannot trust (another service, a conversation, a channel). */
  untrustedRead?: boolean
  /** The server holds the turn's complete, closed record of tools, and it shows only the plan's. */
  onlyPlanTools?: boolean
}
export type AutoTarget = {
  id: string
  target: Target
  grant?: Grant
  rule?: AutoRule
  refused?: boolean
  canStop: boolean
}
export type AutoReason =
  | 'no_rule'
  | 'unattended'
  | 'untrusted'
  | 'destructive'
  | 'refused'
  | 'spend'
  | 'steps'
  | 'daily'
  | 'unrecorded'
export type AutoDecision =
  { auto: true; caps: (number | null)[] } | { auto: false; reason: AutoReason }

export const attended = (turn: AutoTurn) =>
  turn.person &&
  !turn.wake &&
  !turn.voice &&
  !turn.external &&
  turn.audience === 'owner' &&
  !turn.readOverview

/**
 * Sends without the card only when a person is behind the turn, nothing in it is destructive,
 * every external step falls in a connection whose owner turned the rule on, within its caps, and
 * the turn's full record shows it ran only the plan's own tools. Anything else keeps the card.
 */
export function decide(input: {
  turn: AutoTurn
  action?: 'followUp' | 'stop'
  steps: { destination: string }[]
  targets: AutoTarget[]
  sentToday: Record<string, number>
}): AutoDecision {
  const { turn, action, steps, targets, sentToday } = input

  if (!attended(turn)) return { auto: false, reason: 'unattended' }
  if (turn.untrustedRead) return { auto: false, reason: 'untrusted' }
  if (action === 'stop') return { auto: false, reason: 'destructive' }
  const external = steps.filter((s) => s.destination !== 'local')

  if (!external.length) return { auto: false, reason: 'no_rule' }
  const perConnection = new Map<string, number>()

  for (const step of external) {
    const t = targets.find((c) => c.id === step.destination)

    if (!t?.rule || t.grant !== 'approve') return { auto: false, reason: 'no_rule' }
    if (t.refused) return { auto: false, reason: 'refused' }
    if (
      spendCap(t.target, t.rule) === undefined ||
      (!t.canStop && spendUnit(t.target.provider) !== 'acu')
    )
      return { auto: false, reason: 'spend' }
    perConnection.set(t.id, (perConnection.get(t.id) ?? 0) + 1)
  }
  for (const [id, count] of perConnection) {
    const rule = targets.find((c) => c.id === id)!.rule!

    // The cap is on the whole plan, local steps included; the day counts each step sent.
    if (steps.length > rule.maxSteps) return { auto: false, reason: 'steps' }
    if ((sentToday[id] ?? 0) + count > rule.maxPerDay) return { auto: false, reason: 'daily' }
  }
  if (!turn.onlyPlanTools) return { auto: false, reason: 'unrecorded' }

  return {
    auto: true,
    caps: steps.map((s) => {
      const t = targets.find((c) => c.id === s.destination)

      return t?.rule ? (spendCap(t.target, t.rule) ?? null) : null
    }),
  }
}

/** Whether a rule may be set on this connection for this Bot. */
export const ruleFits = (target: Target, grant: Grant | undefined, rule: AutoRule) =>
  grant === 'approve' && spendCap(target, rule) !== undefined
