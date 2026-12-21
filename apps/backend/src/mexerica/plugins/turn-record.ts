// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The turn's own account of the tools it ran: the only thing that lets a plan skip the card (MEP-1421).
import { planEvidence } from '../engine/plan-evidence'

import { AUTO_SAFE } from './turn-guard'

import type { RecordPlan, Scope } from './contract'
import type { Services } from './service'

/**
 * Every tool the turn ran up to the plan, and the runtime that kept it. `complete` only when a
 * sequence proves no event was missed; `closed` only when nothing after the plan's own call can
 * still land in it.
 */
export type TurnRecord = {
  runtime: string
  complete: boolean
  closed: boolean
  tools: readonly string[]
}
export type TurnRecords = {
  /** Runtimes whose turns carry a record like this. Without one, the card always stays. */
  runtimes: readonly string[]
  read: (
    turn: Scope & {
      botId: string
      sessionId: string
      chatId: string
      planId: string
      turnKey?: string
      proposalId?: string
    },
  ) => Promise<TurnRecord | undefined>
}

export const turnRecords = (readPlan: Services['store']['find']): TurnRecords => ({
  runtimes: ['mexerica-engine@1'],
  async read({ botId, sessionId, chatId, planId, turnKey, proposalId, ...scope }) {
    if (proposalId === undefined || turnKey === undefined) return
    const plan: RecordPlan = await readPlan(scope, planId)
    const record = planEvidence(plan.nativeTurn, { sessionId, turnKey, proposalId })

    if (
      !record ||
      plan.id !== planId ||
      plan.botId !== botId ||
      plan.sessionId !== chatId ||
      plan.turnKey !== turnKey
    )
      return

    return {
      runtime: 'mexerica-engine@1',
      complete: true,
      closed: true,
      tools: record.events.map((e) => e.name),
    }
  },
})

/** Only a record from a runtime declared to keep one counts; any other keeps the card. */
export const onlyPlanTools = (record: TurnRecord | undefined, runtimes: readonly string[]) =>
  Boolean(
    record &&
    runtimes.includes(record.runtime) &&
    record.complete &&
    record.closed &&
    record.tools.length > 0 &&
    record.tools.every((tool) => AUTO_SAFE.has(tool)),
  )
