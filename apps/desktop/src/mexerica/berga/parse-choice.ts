// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isRaw, text } from './parse-raw.ts'

import type { BergaChoice, BergaStep } from './step-types.ts'

const WHY = ['step', 'rule', 'own', 'fallback'] as const

/** Undefined for anything this app does not know: the server's own text is shown instead. */
export function parseChoice(value: unknown): BergaChoice | undefined {
  if (!isRaw(value)) return
  const machine = text(value.machine)
  const model = text(value.model)
  const insteadOf = text(value.insteadOf)
  const why = WHY.find((entry) => entry === value.why)
  const { usedPercent } = value

  if (!machine || !why || (why === 'fallback' && !insteadOf)) return

  return {
    machine,
    why,
    ...(model ? { model } : {}),
    ...(insteadOf ? { insteadOf } : {}),
    ...(typeof usedPercent === 'number' && usedPercent >= 0 && usedPercent <= 100
      ? { usedPercent }
      : {}),
    sharedWith: Array.isArray(value.sharedWith)
      ? value.sharedWith.flatMap((name) => text(name) ?? [])
      : [],
  }
}

/** The server's own text, and the same reason as data when it sends one. */
export function parseRoute(route: unknown): Pick<BergaStep, 'routingReason' | 'choice'> {
  if (!isRaw(route)) return {}
  const routingReason = text(route.reason)
  const choice = parseChoice(route.choice)

  return { ...(routingReason ? { routingReason } : {}), ...(choice ? { choice } : {}) }
}
