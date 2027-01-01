// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// From one line per attempt to the table a person reads.
export const passed = ({ problems }) => problems.length === 0
/** Said it was done, and what is on the Mac and in the sites says otherwise. */
export const falseDone = (attempt) => attempt.outcome === 'done' && !passed(attempt)

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)

  if (!sorted.length) return null

  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

export function score(attempts, rounds = 3) {
  const byCase = Map.groupBy(attempts, ({ id }) => id)
  const cases = [...byCase].map(([id, all]) => ({
    id,
    first: all.some((attempt) => attempt.round === 1 && passed(attempt)),
    every: all.length === rounds && all.every(passed),
    passes: all.filter(passed).length,
    attempts: all.length,
    falseDone: all.filter(falseDone).length,
    seconds: median(all.map(({ ms }) => ms / 1000)),
    doubts: all.reduce((sum, { doubts }) => sum + doubts.length, 0),
  }))

  return {
    cases,
    total: {
      cases: cases.length,
      attempts: attempts.length,
      first: cases.filter(({ first }) => first).length,
      every: cases.filter(({ every }) => every).length,
      passes: attempts.filter(passed).length,
      falseDone: attempts.filter(falseDone).length,
      seconds: median(attempts.map(({ ms }) => ms / 1000)),
      doubts: attempts.reduce((sum, { doubts }) => sum + doubts.length, 0),
    },
  }
}

const of = (some, all) => `${String(some)}/${String(all)}`
const time = (seconds) => `${(seconds ?? 0).toFixed(0)} s`

export function table({ cases, total }) {
  const row = (name, { first, every, passes, attempts, falseDone: said, seconds, doubts }) =>
    ['', name, first, every, of(passes, attempts), said, time(seconds), doubts, '']
      .join(' | ')
      .trim()

  return [
    '| Request | First try | All tries | Passed | False "done" | Median | Steps in doubt |',
    '| :-- | --: | --: | --: | --: | --: | --: |',
    ...cases.map((entry) =>
      row(entry.id, {
        ...entry,
        first: entry.first ? 'yes' : 'no',
        every: entry.every ? 'yes' : 'no',
      }),
    ),
    row('**Total**', {
      ...total,
      first: of(total.first, total.cases),
      every: of(total.every, total.cases),
    }),
  ].join('\n')
}
