// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a work that stopped still has to do, from its own record and not from what the Bot remembers.
import { textFingerprint } from './step-draft.ts'
import { saves } from './work-step.ts'

import type { Place } from './step-place.ts'
import type { WindowView } from './window-view.ts'
import type { WorkMark, WorkStep } from './work-step.ts'
import type { ToolRefusal } from '../../skyberga/live/live-transport.ts'

export type StepReport = {
  index: number
  status: 'done' | 'unconfirmed' | 'failed' | 'uncertain' | 'cancelled'
  reason?: ToolRefusal | 'recipient_unknown' | 'notice_unavailable'
  saved?: true
  sentItem?: true
  ms: number
}
export type WorkReport = {
  work: string
  status: 'running' | 'paused' | 'done' | 'failed' | 'uncertain' | 'cancelled' | 'stopped'
  steps: StepReport[]
  total: number
  marks: ({ index: number } & WorkMark)[]
  left: Record<string, unknown>[]
  screen: WindowView | null
}

const appOf = ({ direct }: WorkStep) =>
  direct?.action === 'open_app' || direct?.action === 'switch_app' ? direct.app : null

type Block =
  | { status: 'cancelled'; reason?: 'notice_unavailable' }
  | { status: 'uncertain'; reason: 'already_handled' | 'unconfirmed' }

export function effectRecord(typed: Map<string, string>) {
  const attempts = new Map<string, Block>()
  const windowKey = ({ window }: Place) => `${window.appPid}:${window.windowId}`
  const textAt = (place: Place | null) => (place ? (typed.get(windowKey(place)) ?? '') : '')
  const saveAt = (place: Place) => `save:${windowKey(place)}:${textAt(place)}`
  const terminal = (step: WorkStep) => step.ends || saves(step)
  const key = (step: WorkStep, text: string) =>
    textFingerprint(
      JSON.stringify([
        step.ends ?? 'save',
        step.recipient?.normalize('NFKC').toLowerCase().replace(/^@/, ''),
        text,
      ]),
    )

  return {
    textAt,
    add(step: WorkStep, place: Place | null, cancelled?: 'cancelled' | 'notice_unavailable') {
      if (!cancelled && place && step.step?.action === 'type_text')
        typed.set(windowKey(place), textFingerprint(step.step.args.text))
      if (!terminal(step)) return
      const block: Block = cancelled
        ? {
            status: 'cancelled',
            ...(cancelled === 'notice_unavailable' && { reason: cancelled }),
          }
        : { status: 'uncertain', reason: 'already_handled' }

      attempts.set(key(step, textAt(place)), block)
      if (place && saves(step)) attempts.set(saveAt(place), block)
    },
    block(
      steps: readonly WorkStep[],
      index: number,
      place: Place | null,
      textInDoubt: boolean,
    ): Block | undefined {
      const current = steps[index]!

      if (textInDoubt && terminal(current)) return { status: 'uncertain', reason: 'unconfirmed' }
      if (!attempts.size) return
      const saved = place && saves(current) && attempts.get(saveAt(place))

      if (saved) return saved
      let text = textAt(place)

      if (index > 0) return terminal(current) ? attempts.get(key(current, text)) : undefined

      for (const step of steps) {
        const prior = terminal(step) && attempts.get(key(step, text))

        if (prior) return prior
        if (step.step?.action === 'type_text') text = textFingerprint(step.step.args.text)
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
