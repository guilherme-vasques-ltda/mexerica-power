// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a work that stopped still has to do, from its own record and not from what the Bot remembers.
import { createHash } from 'node:crypto'
import type { StepReport, WorkReport } from './step-work.ts'
import type { WorkStep } from './work-step.ts'

const appOf = ({ direct }: WorkStep) =>
  direct?.action === 'open_app' || direct?.action === 'switch_app' ? direct.app : null

export function sendRecord() {
  const attempts = new Set<string>()
  const key = (step: WorkStep, text: string) =>
    createHash('sha256')
      .update(
        JSON.stringify([
          step.ends,
          step.recipient?.normalize('NFKC').toLowerCase().replace(/^@/, ''),
          text,
        ]),
      )
      .digest('hex')

  return {
    add: (step: WorkStep, text: string) => attempts.add(key(step, text)),
    has: (step: WorkStep, text: string) => attempts.has(key(step, text)),
    repeats(steps: readonly WorkStep[], last: string) {
      if (!attempts.size) return false
      let text = last

      for (const step of steps) {
        if (step.ends) return step.ends === 'send' && attempts.has(key(step, text))
        if (step.step?.action === 'type_text') text = step.step.args.text
      }

      return false
    },
  }
}

/**
 * The steps nobody did, as the Bot wrote them, with the way back to their app first. Empty when
 * something may have gone out unseen, or the person said no: then nothing is safe to repeat.
 */
export function stepsLeft(
  steps: readonly WorkStep[],
  over: readonly StepReport[],
  status: WorkReport['status'],
): Record<string, unknown>[] {
  const last = over.at(-1)

  if ((status !== 'failed' && status !== 'stopped') || last?.status === 'uncertain') return []
  const next = last?.status === 'failed' ? last.index : over.length
  const left = steps.slice(next).map(({ said }) => said)
  const before = steps.slice(0, next)
  const place = before.findLast((step) => appOf(step) || step.direct?.action === 'open_url')
  const app = place && appOf(place)
  const first = steps[next]

  if (!first || !app || appOf(first) || first.direct?.action === 'open_url') return left

  return [{ action: 'switch_app', app }, ...left]
}
