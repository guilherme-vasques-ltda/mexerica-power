// Asks the person's own AI for the missing answers of a trial, one call after another.
import { randomInt } from 'node:crypto'

import { withContentRule } from '../agent-prompt/content-rule'
import { reserveInterview } from '../bot-interview/access'

import { beatTrial, endRun, saveAnswer, SIDES } from './store'

import type { Asked } from '../bot-interview/ask'
import type { Side, TrialDoc } from './store'

const HEARTBEAT_MS = 30_000

export type TrialAsk = (
  question: { system: string; text: string },
  signal: AbortSignal,
) => Promise<Asked>

export const drawSide = (): Side => (randomInt(2) === 0 ? 'a' : 'b')

/** The same for both answers, but for the skill. */
export const trialSystem = (skill?: string) =>
  withContentRule(
    [
      'Answer the request directly, in its language.',
      'You have no tools here: nothing can be sent, read, run or changed. Never say that you did any of it. When something is missing, say what is missing.',
      ...(skill === undefined
        ? []
        : [
            'Follow the skill below where it applies to the request. Do not mention it.',
            `<skill>\n${skill.replaceAll('</skill>', '')}\n</skill>`,
          ]),
    ].join('\n\n'),
  )

/** The order is drawn apart from the sides, so how far a run got says nothing about them. */
function missing({ cases }: TrialDoc) {
  return cases.flatMap(({ prompt, withSide, answers }, index) => {
    const sides = randomInt(2) === 0 ? SIDES : SIDES.toReversed()

    return sides
      .filter((side) => answers[side] === undefined)
      .map((side) => ({ index, side, prompt, helped: side === withSide }))
  })
}

/** Every answer is in when it gives true. */
export async function runTrial(
  row: TrialDoc,
  skill: string,
  ask: TrialAsk,
  stop: AbortController,
): Promise<boolean> {
  const beat = setInterval(() => {
    void beatTrial(row).then(
      (alive) => {
        if (!alive) stop.abort()
      },
      () => {},
    )
  }, HEARTBEAT_MS)

  try {
    for (const { index, side, prompt, helped } of missing(row)) {
      if (stop.signal.aborted || !(await beatTrial(row))) return false
      if (!(await reserveInterview(row.userId))) {
        await endRun(row, { status: 'stopped', failure: 'limit' })

        return false
      }
      const question = { system: trialSystem(helped ? skill : undefined), text: prompt }
      const asked = await ask(question, stop.signal)

      if (stop.signal.aborted) return false
      if ('failure' in asked) {
        await endRun(row, { status: 'stopped', failure: asked.failure })

        return false
      }
      if (!(await saveAnswer(row, index, side, asked.answer))) return false
    }

    return await endRun(row, {
      status: 'marking',
      answeredAt: new Date(),
      // Without a reading from before, there is nothing to compare the next one with.
      ...(row.before.length === 0 && { spent: [] }),
    })
  } finally {
    clearInterval(beat)
  }
}
