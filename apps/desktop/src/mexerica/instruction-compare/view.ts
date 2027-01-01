import type {
  Comparison,
  ComparisonCase,
  ComparisonTotals,
} from '../../../shared/mexerica/instruction-compare'

export type BlindCase = Omit<ComparisonCase, 'newSide'>
export type Outcome = 'new' | 'old' | 'tie' | 'same'

/** What the blind step may see: never the side that is new. */
export const blindCases = (cases: ComparisonCase[]): BlindCase[] =>
  cases.map(({ id, title, prompt, watch, answers, same, choice }) => ({
    id,
    title,
    prompt,
    watch,
    ...(answers ? { answers } : {}),
    ...(same ? { same } : {}),
    ...(choice ? { choice } : {}),
  }))

export function firstCaseToChoose(cases: ComparisonCase[]): number {
  const found = cases.findIndex((each) => !each.same && each.choice === undefined)

  return found === -1 ? 0 : found
}

export const caseOutcome = (each: ComparisonCase): Outcome => {
  if (each.same) return 'same'
  if (each.choice === 'tie') return 'tie'

  return each.choice === each.newSide ? 'new' : 'old'
}

export function comparisonTotals(comparison: Comparison): ComparisonTotals {
  if (comparison.totals) return comparison.totals
  const totals = { new: 0, old: 0, tie: 0, same: 0 }

  for (const each of comparison.cases) totals[caseOutcome(each)] += 1

  return totals
}
