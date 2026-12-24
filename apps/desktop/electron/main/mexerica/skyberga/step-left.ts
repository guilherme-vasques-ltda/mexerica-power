// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a work that stopped still has to do, from its own record and not from what the Bot remembers.
import { createHash } from 'node:crypto'
import type { StepReport, WorkReport } from './step-work.ts'
import { saves } from './work-step.ts'
import type { WorkStep } from './work-step.ts'

const appOf = ({ direct }: WorkStep) =>
  direct?.action === 'open_app' || direct?.action === 'switch_app' ? direct.app : null

type Block =
  | { status: 'cancelled'; reason?: 'notice_unavailable' }
  | { status: 'uncertain'; reason: 'already_handled' | 'unconfirmed' }

export function effectRecord() {
  const attempts = new Map<string, Block>()
  const terminal = (step: WorkStep) => step.ends || saves(step)
  const key = (step: WorkStep, text: string) =>
    createHash('sha256')
      .update(
        JSON.stringify([
          step.ends ?? 'save',
          step.recipient?.normalize('NFKC').toLowerCase().replace(/^@/, ''),
          text,
        ]),
      )
      .digest('hex')

  return {
    add(step: WorkStep, text: string, cancelled?: 'cancelled' | 'notice_unavailable') {
      if (!terminal(step)) return
      attempts.set(
        key(step, text),
        cancelled
          ? {
              status: 'cancelled',
              ...(cancelled === 'notice_unavailable' && { reason: cancelled }),
            }
          : { status: 'uncertain', reason: 'already_handled' },
      )
    },
    block(
      steps: readonly WorkStep[],
      index: number,
      last: string,
      textInDoubt: boolean,
    ): Block | undefined {
      const current = steps[index]!

      if (textInDoubt && terminal(current)) return { status: 'uncertain', reason: 'unconfirmed' }
      if (!attempts.size) return
      if (index > 0) return terminal(current) ? attempts.get(key(current, last)) : undefined
      let text = last

      for (const step of steps) {
        const prior = terminal(step) && attempts.get(key(step, text))

        if (prior) return prior
        if (step.step?.action === 'type_text') text = step.step.args.text
      }
    },
  }
}

export const startingReport = (work: string, steps: readonly WorkStep[]): WorkReport => ({
  work,
  status: 'running',
  steps: [],
  total: steps.length,
  marks: steps.flatMap(({ mark }, index) => (mark ? [{ index, ...mark }] : [])),
  left: [],
  screen: null,
})

export function stepReport(
  step: WorkStep,
  index: number,
  began: number,
  status: StepReport['status'],
  reason?: StepReport['reason'],
  sentItem = false,
): StepReport {
  return {
    index,
    status,
    ...(reason && { reason }),
    ...(status === 'done' && saves(step) && { saved: true }),
    ...(sentItem && { sentItem }),
    ms: Math.round(performance.now() - began),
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

  if (
    (status !== 'failed' && status !== 'stopped') ||
    last?.status === 'uncertain' ||
    last?.reason === 'approval_expired' ||
    last?.reason === 'locked'
  )
    return []
  const next = last?.status === 'failed' ? last.index : over.length
  const left = steps.slice(next).map(({ said }) => said)
  const before = steps.slice(0, next)
  const place = before.findLast((step) => appOf(step) || step.direct?.action === 'open_url')
  const app = place && appOf(place)
  const first = steps[next]

  if (!first || !app || appOf(first) || first.direct?.action === 'open_url') return left

  return [{ action: 'switch_app', app }, ...left]
}
