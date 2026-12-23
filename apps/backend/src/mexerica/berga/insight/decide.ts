// Whether the BERGA has one thing worth telling (MEP-1760). Rules only: nothing here reads an
// account, keeps a record or sends a notice. Every doubt and every failure ends in silence.
//
// A later delivery step, not written here, must hold to the person's quiet hours and focus
// (berga/brief-policy) and take its slot with claimOutreach (bot-initiative/store), the single
// daily cap on messages nobody asked for, instead of counting on its own. It also has to show the
// title, message and quotes as plain text, never as Markdown or HTML: no filter of links is whole.
import { proposalAsk, verdictAsk } from './ask'
import { proofProblem } from './proofs'
import { isRepeat } from './repeat'

import type { Moment } from './ask'
import type { Finding, Material } from './finding'
import type { ProofProblem } from './proofs'
import type { Told } from './repeat'
import type { ToollessAsk } from '../../toolless-answer'

export type Silence =
  | ProofProblem
  | 'nothing_to_cross'
  | 'no_proposal'
  | 'nothing_found'
  | 'repeated'
  | 'no_verdict'
  | 'judge_quiet'
  | 'judge_unsure'

export type Decision = { speak: true; finding: Finding } | { speak: false; why: Silence }

/** One tool-less answer. It throws when there is none that can be used. */
export type Ask = <T>(question: ToollessAsk<T>) => Promise<T>

export type InsightInput = Moment & { material: Material; told: readonly Told[] }

const quiet = (why: Silence): Decision => ({ speak: false, why })

const answered = <T>(ask: Ask, question: ToollessAsk<T>) => ask(question).catch(() => null)

export async function decide(input: InsightInput, ask: Ask): Promise<Decision> {
  const { material, told, now } = input

  if (material.emails.length === 0 || material.events.length === 0) return quiet('nothing_to_cross')
  const proposal = await answered(ask, proposalAsk(material, input))

  if (!proposal) return quiet('no_proposal')
  const { finding } = proposal

  if (!finding) return quiet('nothing_found')
  const problem = proofProblem(finding, material)

  if (problem) return quiet(problem)
  if (isRepeat(finding, told, now)) return quiet('repeated')
  const judged = await answered(ask, verdictAsk(finding, material, input))

  if (!judged) return quiet('no_verdict')
  if (judged.verdict === 'unsure') return quiet('judge_unsure')

  return judged.verdict === 'interrupt' ? { speak: true, finding } : quiet('judge_quiet')
}
