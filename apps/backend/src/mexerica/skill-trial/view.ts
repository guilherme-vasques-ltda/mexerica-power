// What the app gets of a trial. Before the last mark nothing in it tells the sides apart.
import { SIDES } from './store'
import { SPENT_WAIT_MS } from './usage'

import type { TrialDoc } from './store'

/** A wait the server lost, as in a restart, ends by itself. */
const readingLate = ({ answeredAt }: TrialDoc) =>
  answeredAt !== undefined && Date.now() - answeredAt.getTime() > SPENT_WAIT_MS + 60_000

export function trialView(row: TrialDoc) {
  const { _id, ai, status, failure, cases, answeredAt, createdAt } = row
  const finished = status === 'finished'
  const shown = status === 'marking' || finished
  const spent = row.spent ?? (readingLate(row) ? [] : undefined)
  const score = (helped: boolean) =>
    cases.filter(({ withSide, right }) =>
      SIDES.some((side) => (side === withSide) === helped && right[side]),
    ).length

  return {
    id: _id,
    ai,
    status,
    ...(failure && { failure }),
    done: cases.reduce((sum, { answers }) => sum + Object.keys(answers).length, 0),
    total: cases.length * SIDES.length,
    cases: cases.map(({ prompt, answers, right, withSide }) => ({
      prompt,
      ...(shown && { answers, right }),
      ...(finished && { withSide }),
    })),
    ...(finished && { score: { with: score(true), without: score(false) } }),
    /** Absent while the AI's next reading has not come; empty when it does not say. */
    ...(spent && { spent }),
    createdAt: createdAt.toISOString(),
    ...(answeredAt && { answeredAt: answeredAt.toISOString() }),
  }
}
