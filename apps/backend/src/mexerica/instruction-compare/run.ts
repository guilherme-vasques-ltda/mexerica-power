// Asks the Bot's AI for the missing answers of a comparison, one call after another.
import { randomInt } from 'node:crypto'

import { reserveInterview } from '../bot-interview/access'
import { interviewQuestion } from '../bot-interview/prompts'

import { beatComparison, completeRun, endRun, saveAnswer } from './store'

import type { ComparisonCase, ComparisonDoc, Side } from './store'
import type { Asked, InterviewBot } from '../bot-interview/ask'

const HEARTBEAT_MS = 30_000

export type ComparisonAsk = (
  bot: InterviewBot,
  question: { system: string; text: string },
  signal: AbortSignal,
) => Promise<Asked>

export type Texts = { before: string; after: string }

export const drawSide = (): Side => (randomInt(2) === 0 ? 'a' : 'b')

const normalised = (answer: string) => answer.trim().replaceAll(/\s+/gu, ' ')

/**
 * The sides of a case still without an answer. Which text is asked first is drawn apart from which
 * side is new, so how far a run got says nothing about the sides.
 */
function missing({ newSide, answers }: ComparisonCase) {
  const oldSide: Side = newSide === 'a' ? 'b' : 'a'
  const both = [
    { side: newSide, text: 'after' as const },
    { side: oldSide, text: 'before' as const },
  ]

  if (randomInt(2) === 0) both.reverse()

  return both.filter(({ side }) => answers[side] === undefined)
}

export async function runComparison(
  bot: InterviewBot,
  row: ComparisonDoc,
  texts: Texts,
  ask: ComparisonAsk,
  stop: AbortController,
) {
  const beat = setInterval(() => {
    void beatComparison(row).then(
      (alive) => {
        if (!alive) stop.abort()
      },
      () => {},
    )
  }, HEARTBEAT_MS)

  try {
    for (const each of row.cases) {
      for (const { side, text } of missing(each)) {
        if (stop.signal.aborted || !(await beatComparison(row))) return
        if (!(await reserveInterview(bot.userId))) {
          await endRun(row, { status: 'stopped', failure: 'limit' })

          return
        }
        const question = interviewQuestion(bot.title, texts[text], each.prompt)
        const asked = await ask(bot, question, stop.signal).catch((): Asked => ({
          failure: 'no_answer',
        }))

        if (stop.signal.aborted) return
        if ('failure' in asked) {
          await endRun(row, { status: 'stopped', failure: asked.failure })

          return
        }
        each.answers[side] = asked.answer
        const { a, b } = each.answers
        const same = a !== undefined && b !== undefined && normalised(a) === normalised(b)

        if (!(await saveAnswer(row, each.id, { side, answer: asked.answer, same }))) return
      }
    }
    await completeRun(row)
  } finally {
    clearInterval(beat)
  }
}
