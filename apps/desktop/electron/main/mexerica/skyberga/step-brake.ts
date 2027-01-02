// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The brake of one request: what failed is not tried again on the same screen, and after several
// calls in a row with nothing done Skyberga stops, for the Agent to tell the person.
import { textFingerprint } from './step-draft.ts'

import type { Sight } from './window-view.ts'
import type { StepReport, WorkReport } from './step-left.ts'
import type { WorkStep } from './work-step.ts'

/** Calls in a row that failed before nothing else runs in this request. */
export const GIVES_UP = 5
/** Why a step may fail the same way again. A pause or a busy person is over by the next call. */
const LASTS = new Set<StepReport['reason']>([
  'target_changed',
  'not_found',
  'failed',
  'recipient_unknown',
  'effect_unknown',
  'locked',
])

export function createBrake() {
  let turn = ''
  let inRow = 0
  const failed = new Set<string>()
  // As the Agent wrote it: the same button, now with who the message is for, is another step.
  const key = ({ said }: WorkStep, content: string) =>
    textFingerprint(JSON.stringify([said, content]))

  return {
    turn(next: string) {
      if (next === turn) return
      turn = next
      inRow = 0
      failed.clear()
    },
    /**
     * Whether the step at `index` stays undone: too many calls did nothing, or it is the first of a
     * call and failed already on the screen that is still there. A saved request has no Agent to
     * find another way.
     */
    async holds(
      { steps, saved, report }: { steps: readonly WorkStep[]; saved?: boolean; report: WorkReport },
      index: number,
      shown: string | null | undefined,
      look: () => Promise<Sight | null>,
    ) {
      if (saved) return false
      if (inRow >= GIVES_UP) return true
      if (index || !shown || !failed.has(key(steps[0]!, shown))) return false
      if ((await look())?.content !== shown) return false
      report.repeated = true

      return true
    },
    /**
     * How a call ended, with the screen it left. Tells how many in a row did nothing. Only a step
     * that was tried and `refused` fails the same way again: one stopped because the place changed
     * goes on once the Agent has seen it.
     */
    over(
      { status, steps: told, resumed }: WorkReport,
      steps: readonly WorkStep[],
      refused: boolean,
      content?: string,
    ) {
      const last = told.at(-1)
      const step = last && steps[last.index]

      // Only a look at the screen.
      if (!step) return inRow
      if (told.some((one) => one.status === 'done')) inRow = 0
      // The same words, and what was out of view may be in it now. A scroll may leave no other sign.
      const went = told.filter((one) => one.status === 'done' || one.status === 'unconfirmed')

      if (went.some((one) => steps[one.index]?.direct?.action === 'window_scroll')) failed.clear()
      if (status !== 'failed' || resumed || !LASTS.has(last.reason)) return inRow
      inRow++
      if (refused && content) failed.add(key(step, content))

      return inRow
    },
  }
}
