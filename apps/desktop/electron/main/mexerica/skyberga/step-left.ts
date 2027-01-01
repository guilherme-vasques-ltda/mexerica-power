// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a work that stopped still has to do, from its own record and not from what the Bot remembers.
import { textFingerprint } from './step-draft.ts'
import { norm } from './named-alike.ts'
import { DRAFT_SHORTCUTS, saves } from './work-step.ts'

import type { Place } from './step-place.ts'
import type { WindowView } from './window-view.ts'
import type { WorkMark, WorkStep } from './work-step.ts'
import type { ToolRefusal } from '../../skyberga/live/live-transport.ts'

export type StepReport = {
  index: number
  status: 'done' | 'unconfirmed' | 'failed' | 'uncertain' | 'cancelled'
  reason?: ToolRefusal | 'recipient_unknown' | 'notice_unavailable'
  saved?: true
  savedOnDesktop?: true
  sentItem?: true
  /** The app asked for a name instead of saving. */
  askedName?: true
  /** The page confirmed the form in words that were not there before. */
  answered?: true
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
  /** The person or a safety check paused this work and it went on. */
  resumed?: true
  /** A form button was held back: fields it would send were typed before a pause. */
  fieldsBeforePause?: true
}

const appOf = ({ direct }: WorkStep) =>
  direct?.action === 'open_app' || direct?.action === 'switch_app' ? direct.app : null

type Block =
  | { status: 'cancelled'; reason?: 'notice_unavailable' }
  | { status: 'uncertain'; reason: 'already_handled' | 'unconfirmed' }

const action = ({ step, direct, selector }: WorkStep) =>
  selector
    ? [selector.role, norm(selector.redactedLabel), step]
    : direct.action === 'keys'
      ? ['keys', direct.keys]
      : direct

export function effectRecord(typed: Map<string, string>) {
  const attempts = new Map<string, Block>()
  const interrupted = new Set<string>()
  const windowKey = ({ window }: Place) => `${window.appPid}:${window.windowId}`
  const at = (steps: readonly WorkStep[], place: Place | null) => {
    const first = steps[0]!
    const opens = appOf(first) || first.direct?.action === 'open_url'

    return textFingerprint(
      JSON.stringify([!opens && place ? windowKey(place) : null, steps.map(action)]),
    )
  }
  const textAt = (place: Place | null) => (place ? (typed.get(windowKey(place)) ?? '') : '')
  const saveAt = (place: Place) => `save:${windowKey(place)}:${textAt(place)}`
  const terminal = (step: WorkStep) => step.ends || saves(step)
  const key = (step: WorkStep, text: string) =>
    textFingerprint(
      JSON.stringify([
        step.ends ?? 'save',
        (step.ends === 'delete' ? step.mark?.to : step.recipient)
          ?.normalize('NFKC')
          .toLowerCase()
          .replace(/^@/, ''),
        text,
      ]),
    )

  return {
    textAt,
    interrupted(steps: readonly WorkStep[], index: number, place: Place | null) {
      const step = steps[index]!

      if (terminal(step)) return
      interrupted.add(at([step], place))
      if (index > 0) interrupted.add(at(steps, place))
    },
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
    countableEnd(steps: readonly WorkStep[], index: number, place: Place | null) {
      const seen = new Set<string>()
      let text = textAt(place)
      let end = index

      for (; end < steps.length; end++) {
        const step = steps[end]!
        const { direct, said } = step

        if (
          end > index &&
          (appOf(step) ||
            direct?.action === 'open_url' ||
            (direct?.action === 'keys' &&
              said.ends === undefined &&
              DRAFT_SHORTCUTS.includes(direct.keys)))
        )
          break

        if (terminal(step)) {
          const id = key(step, text)

          if (end > index && (seen.has(id) || attempts.has(id))) break
          seen.add(id)
        }
        if (step.step?.action === 'type_text') text = textFingerprint(step.step.args.text)
      }

      return end
    },
    block(
      steps: readonly WorkStep[],
      index: number,
      place: Place | null,
      textInDoubt: boolean,
    ): Block | undefined {
      const current = steps[index]!

      if (
        interrupted.size &&
        (interrupted.has(at([current], place)) ||
          (index === 0 && steps.length > 1 && interrupted.has(at(steps, place))))
      )
        return { status: 'uncertain', reason: 'already_handled' }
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

/** A copy of the report, told as paused while the work waits on a pause. */
export const reportedAs = (report: WorkReport, paused: boolean): WorkReport =>
  structuredClone(report.status === 'running' && paused ? { ...report, status: 'paused' } : report)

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
  proof?: { sentItem: boolean; savedOnDesktop?: true; askedName?: true; answered?: boolean },
): StepReport {
  return {
    index,
    status,
    ...(reason && { reason }),
    ...(status === 'done' && saves(step) && !proof?.askedName && { saved: true }),
    ...(status === 'done' && step.saveAs && proof?.savedOnDesktop && { savedOnDesktop: true }),
    ...(proof?.sentItem && { sentItem: true }),
    ...(proof?.askedName && { askedName: true }),
    ...(status === 'done' && proof?.answered && { answered: true }),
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
