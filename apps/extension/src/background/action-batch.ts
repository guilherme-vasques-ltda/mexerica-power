import type { PageChanges } from './page-changes'
import type { BatchAction, ExtensionCallResult } from '../shared/protocol'

/**
 * `confirmed`: the field holds the value, or the address asked for opened. `changed`: the page shows
 * an effect, which is not yet proof of the goal. `pressed`: went out and never leaves a sign, such as
 * a scroll. `uncertain`: went out and nothing shows how it ended, so it is not sent again blindly.
 */
export type StepStatus = 'confirmed' | 'changed' | 'pressed' | 'uncertain' | 'failed' | 'refused'

export type StepReport = {
  index: number
  /** The one the caller gave this step. */
  id?: string
  status: StepStatus
  code?: ExtensionCallResult['code']
  error?: string
  changes?: PageChanges
}

export type BatchReport = {
  status: 'done' | 'stopped' | 'uncertain'
  /** Why it ended between two steps; what is left starts at `steps.length`. */
  reason?: 'person' | 'time' | 'new_page'
  steps: StepReport[]
}

/** Past this, no other step starts, so the answer still arrives before the server gives up. */
export const BATCH_START_MS = 120_000
/** When everything has to have ended, a question to the person included. */
export const BATCH_END_MS = 165_000

/** Steps that need nothing from the page they start on; any other was chosen by reading it. */
const ANY_PAGE = new Set<BatchAction['kind']>(['open', 'navigate', 'back', 'wait', 'scroll'])

/** Runs the steps in order and ends at the first one that is not known to have worked. */
export async function runActionBatch(args: {
  actions: readonly BatchAction[]
  step: (action: BatchAction) => Promise<Omit<StepReport, 'index'>>
  stopped: () => boolean
  /** Whether the page the targets came from gave way to another one. */
  newPage: () => Promise<boolean>
  /** When the call arrived: a wait for the tab counts too. */
  receivedAt: number
  now?: () => number
}): Promise<BatchReport> {
  const now = args.now ?? Date.now
  const startBy = args.receivedAt + BATCH_START_MS
  const steps: StepReport[] = []

  for (const [index, action] of args.actions.entries()) {
    if (args.stopped()) return { status: 'stopped', reason: 'person', steps }
    if (now() > startBy) return { status: 'stopped', reason: 'time', steps }
    if (index > 0 && !ANY_PAGE.has(action.kind) && (await args.newPage())) {
      return { status: 'stopped', reason: 'new_page', steps }
    }
    const report = await args.step(action)

    steps.push({ index, ...(action.id ? { id: action.id } : {}), ...report })
    if (report.status === 'uncertain') return { status: 'uncertain', steps }
    if (report.status === 'failed' || report.status === 'refused')
      return { status: 'stopped', steps }
  }

  return { status: 'done', steps }
}
