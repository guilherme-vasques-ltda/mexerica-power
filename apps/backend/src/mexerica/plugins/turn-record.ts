// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The turn's own account of the tools it ran: the only thing that lets a plan skip the card (MEP-1421).
import { AUTO_SAFE } from './turn-guard'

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
  read: (turn: { sessionId: string; turnKey?: string }) => Promise<TurnRecord | undefined>
}

/** No runtime numbers its tool events today, so no turn can prove it ran only the plan's tools. */
export const turnRecords: TurnRecords = { runtimes: [], read: async () => undefined }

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
