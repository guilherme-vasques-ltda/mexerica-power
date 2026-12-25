// Rehearsal of the rules over invented cases with recorded answers (MEP-1760). It shows that the
// rules hold, never that a model would find useful things. Prints counts, not case content.
//
//   cd apps/backend && bun src/mexerica/berga/insight/rehearsal.ts
import { PROPOSE_SYSTEM } from './ask'
import { CASES_NOW } from './case-kit'
import { quietCases } from './cases-quiet'
import { speakCases } from './cases-speak'
import { decide } from './decide'

import type { RehearsalCase } from './case-kit'
import type { Ask, Silence } from './decide'

export const rehearsalCases: RehearsalCase[] = [...speakCases, ...quietCases]

/** Silences that depend on what the recorded answer said, not on a rule of the server. */
const FROM_ANSWER = new Set<Silence>(['nothing_found', 'judge_quiet', 'judge_unsure'])

type Calls = { calls: number; inputChars: number; outputChars: number }

export type Report = {
  cases: number
  rightWarnings: number
  falseAlarms: number
  rightSilences: number
  missedWarnings: number
  /** Silences for a reason other than the one written beforehand. */
  otherReason: string[]
  wrong: string[]
  silences: Partial<Record<Silence, number>>
  categories: Partial<Record<RehearsalCase['category'], { cases: number; right: number }>>
  propose: Calls
  judge: Calls
}

function recordedAsk(testCase: RehearsalCase, report: Report): Ask {
  return (question) => {
    const proposing = question.system === PROPOSE_SYSTEM
    const text = proposing ? testCase.proposal : testCase.verdict
    const count = proposing ? report.propose : report.judge

    count.calls += 1
    count.inputChars += question.system.length + question.prompt.length
    count.outputChars += text.length
    const read = question.parse(text)

    return read ? Promise.resolve(read) : Promise.reject(new Error('unusable answer'))
  }
}

function score(report: Report, testCase: RehearsalCase, outcome: 'speak' | Silence): void {
  const { id, expect, category } = testCase
  const spoke = outcome === 'speak'
  const right = spoke === (expect === 'speak')
  const tally = report.categories[category] ?? { cases: 0, right: 0 }

  report.categories[category] = tally

  tally.cases += 1
  if (right) tally.right += 1
  else report.wrong.push(id)
  if (spoke) report[right ? 'rightWarnings' : 'falseAlarms'] += 1
  else {
    report[right ? 'rightSilences' : 'missedWarnings'] += 1
    report.silences[outcome] = (report.silences[outcome] ?? 0) + 1
    if (right && outcome !== expect) report.otherReason.push(id)
  }
}

export async function rehearse(cases: readonly RehearsalCase[] = rehearsalCases): Promise<Report> {
  const report: Report = {
    cases: cases.length,
    rightWarnings: 0,
    falseAlarms: 0,
    rightSilences: 0,
    missedWarnings: 0,
    otherReason: [],
    wrong: [],
    silences: {},
    categories: {},
    propose: none(),
    judge: none(),
  }

  for (const testCase of cases) {
    const { material, told } = testCase
    const input = { material, told, now: CASES_NOW, locale: 'pt-BR', timeZone: 'America/Sao_Paulo' }
    const decision = await decide(input, recordedAsk(testCase, report))

    score(report, testCase, decision.speak ? 'speak' : decision.why)
  }

  return report
}

const average = (total: number, calls: number) => String(calls ? Math.round(total / calls) : 0)

const size = (name: string, { calls, inputChars, outputChars }: Calls) =>
  `  ${name}: ${String(calls)} calls, ${average(inputChars, calls)} chars in, ${average(outputChars, calls)} chars out on average`

const none = (): Calls => ({ calls: 0, inputChars: 0, outputChars: 0 })

export function formatReport(report: Report): string {
  const reasons = (fromAnswer: boolean) =>
    Object.entries(report.silences)
      .filter(([why]) => FROM_ANSWER.has(why as Silence) === fromAnswer)
      .toSorted(([a], [b]) => a.localeCompare(b))
      .map(([why, count]) => `  ${why}: ${String(count)}`)

  return [
    'Rehearsal with invented cases and recorded answers: proves the rules, not the usefulness.',
    `cases: ${String(report.cases)}`,
    `right warnings: ${String(report.rightWarnings)}`,
    `false alarms: ${String(report.falseAlarms)}`,
    `right silences: ${String(report.rightSilences)}`,
    `missed warnings: ${String(report.missedWarnings)}`,
    `silences for another reason than expected: ${String(report.otherReason.length)}`,
    'silences decided by a server rule:',
    ...reasons(false),
    'silences that follow the recorded answer:',
    ...reasons(true),
    'right by category:',
    ...Object.entries(report.categories).map(
      ([category, { cases, right }]) => `  ${category}: ${String(right)}/${String(cases)}`,
    ),
    'simulated calls (no model was called):',
    size('propose', report.propose),
    size('judge', report.judge),
    ...(report.wrong.length ? [`wrong: ${report.wrong.join(', ')}`] : []),
  ].join('\n')
}

if (import.meta.main) {
  const report = await rehearse()

  process.stdout.write(`${formatReport(report)}\n`)
  if (report.wrong.length || report.otherReason.length) process.exitCode = 1
}
