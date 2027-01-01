// What the app sees of a comparison. Until it is finished nothing here depends on which side is new.
import type { ComparisonCase, ComparisonDoc } from './store'

const answered = ({ answers }: ComparisonCase) =>
  [answers.a, answers.b].filter((answer) => answer !== undefined).length

function caseView(row: ComparisonCase, finished: boolean) {
  const { a, b } = row.answers

  return {
    id: row.id,
    title: row.title,
    prompt: row.prompt,
    watch: row.watch,
    // Both or neither: one answer alone would say which call failed.
    ...(a !== undefined && b !== undefined ? { answers: { a, b } } : {}),
    ...(row.same ? { same: true } : {}),
    ...(row.choice ? { choice: row.choice } : {}),
    ...(finished ? { newSide: row.newSide } : {}),
  }
}

function totals(cases: ComparisonCase[]) {
  const count = { new: 0, old: 0, tie: 0, same: 0 }

  for (const { same, choice, newSide } of cases)
    count[same ? 'same' : choice === 'tie' ? 'tie' : choice === newSide ? 'new' : 'old'] += 1

  return count
}

export function comparisonView(row: ComparisonDoc) {
  const finished = row.status === 'finished'

  return {
    id: row._id,
    status: row.status,
    ...(row.failure ? { failure: row.failure } : {}),
    beforeRevision: row.beforeRevision,
    afterRevision: row.afterRevision,
    progress: {
      done: row.cases.reduce((done, each) => done + answered(each), 0),
      total: row.cases.length * 2,
    },
    cases: row.cases.map((each) => caseView(each, finished)),
    ...(finished ? { totals: totals(row.cases) } : {}),
    createdAt: row.createdAt.toISOString(),
  }
}
