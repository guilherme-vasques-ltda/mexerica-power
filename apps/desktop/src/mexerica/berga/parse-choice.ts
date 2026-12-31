// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isRaw, list, text } from './parse-raw.ts'

import type { BergaAi, BergaCeiling, BergaChoice, BergaStep } from './step-types.ts'

const WHY = ['step', 'rule', 'own', 'fallback'] as const
const CEILINGS = ['unmeasured', 'unread', 'spent', 'runs'] as const

function parseAi(value: unknown): BergaAi | undefined {
  if (!isRaw(value)) return
  const agent = text(value.agent)
  const account = text(value.account)
  const computer = text(value.computer)

  if (!agent) return

  return { agent, ...(account ? { account } : {}), ...(computer ? { computer } : {}) }
}

const parseAis = (value: unknown) => list(value).flatMap((entry) => parseAi(entry) ?? [])

/** Undefined for anything this app does not know: the server's own text is shown instead. */
function parseChoice(value: unknown): BergaChoice | undefined {
  if (!isRaw(value)) return
  const ai = parseAi(value.ai)
  const model = text(value.model)
  const insteadOf = parseAi(value.insteadOf)
  const why = WHY.find((entry) => entry === value.why)
  const { usedPercent } = value

  if (!ai || !why) return

  return {
    ai,
    why,
    ...(model ? { model } : {}),
    ...(insteadOf ? { insteadOf } : {}),
    ...(typeof usedPercent === 'number' && usedPercent >= 0 && usedPercent <= 100
      ? { usedPercent }
      : {}),
    spentTogether: parseAis(value.spentTogether),
    sharedWith: parseAis(value.sharedWith),
  }
}

/** The server's own text, and the same reason as data when it sends one. */
export function parseRoute(route: unknown): Pick<BergaStep, 'routingReason' | 'choice'> {
  if (!isRaw(route)) return {}
  const routingReason = text(route.reason)
  const choice = parseChoice(route.choice)

  return { ...(routingReason ? { routingReason } : {}), ...(choice ? { choice } : {}) }
}

/** Only on a step that waits for it: any other state says more than the ceiling. */
export function parseCeiling(value: unknown, status: unknown): { ceiling?: BergaCeiling } {
  if (!isRaw(value) || status !== 'waiting') return {}
  const kind = CEILINGS.find((entry) => entry === value.kind)
  const receipt = text(value.receipt)

  return kind && receipt
    ? { ceiling: { kind, receipt, ...(value.started === true ? { started: true as const } : {}) } }
    : {}
}
