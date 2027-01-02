// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 367] -- What is told of a list of steps is kept in one place. */
// What a work that stopped still has to do, from its own record and not from what the Bot remembers.
import { namesUnder, pressedNames } from './approve-step.ts'
import { targetIn } from './label-ending.ts'
import { textFingerprint } from './step-draft.ts'
import { norm } from './named-alike.ts'
import { DRAFT_SHORTCUTS, saves } from './work-step.ts'

import type { Aim } from './aim.ts'
import type { AxFacts } from './confirm-policy.ts'
import type { FileFacts } from './file-texts.ts'
import type { Place } from './step-place.ts'
import type { StepCause } from './step-cause.ts'
import type { DownloadAnswer } from './download-ask.ts'
import type { WindowView } from './window-view.ts'
import type { WorkMark, WorkStep } from './work-step.ts'
import type { PersonNote } from '../../../../shared/mexerica/skyberga-notes.ts'
import type { ToolRefusal } from '../../skyberga/live/live-transport.ts'

export type StepReport = {
  index: number
  status: 'done' | 'unconfirmed' | 'failed' | 'uncertain' | 'cancelled'
  /** `read_note`: the person has a note for that app, and the Agent did not have it yet. */
  reason?: ToolRefusal | 'recipient_unknown' | 'notice_unavailable' | 'effect_unknown' | 'read_note'
  /** Why the control was not found, as the window says after the step. */
  cause?: StepCause
  saved?: true
  savedOnDesktop?: true
  sentItem?: true
  /** The app asked for a name instead of saving. */
  askedName?: true
  /** The page confirmed the form in words that were not there before. */
  answered?: true
  file?: FileFacts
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
  /** Safari asked whether this site may download files, and what the person said on the bar. */
  download?: DownloadAnswer
  /** Safari asks something else that only the person may answer. */
  asksPerson?: true
  /** An event of Calendar that may not be saved: its editor is open, or none was seen to open. */
  unsaved?: true
  /** The person or a safety check paused this work and it went on. */
  resumed?: true
  /** Calls in a row of this request that did nothing, this one too. */
  failures?: number
  /** The same step had already failed on this same screen, so it was not tried. */
  repeated?: true
  /** A form button was held back: fields it would send were typed before a pause. */
  fieldsBeforePause?: true
  /** What the person wrote for the app of `screen`. Nothing here reads it. */
  personNote?: PersonNote
}

const appOf = ({ direct }: WorkStep) =>
  direct?.action === 'open_app' || direct?.action === 'switch_app' ? direct.app : null

/** What the screen says a delete is about, and whether a notice says it. */
export type About = { says: string; notice: boolean } | null

/**
 * Null when the screen does not tell it from another one. `picked`: the item a key deletes. Of a
 * button, only what its name deletes counts: "Delete" and "Remove" in a card are for the same thing.
 */
export function aboutOf(aim: Aim | 'many' | null | undefined, picked = false): About {
  if (!aim || aim === 'many' || aim.cut || !(aim.notice || aim.row || (picked && aim.name)))
    return null
  const { name, beside, row, notice } = aim
  const what = picked ? name : targetIn(name)

  return { says: JSON.stringify([what, beside, row, notice]), notice: !!notice }
}

type Block =
  | { status: 'cancelled'; reason?: 'notice_unavailable' }
  | { status: 'uncertain'; reason: 'already_handled' | 'unconfirmed' }
  | { status: 'failed'; reason: 'target_changed' }

const action = ({ step, direct, selector }: WorkStep) =>
  selector
    ? [selector.role, norm(selector.redactedLabel), step]
    : direct.action === 'keys'
      ? ['keys', direct.keys]
      : direct

const nameOf = (step: WorkStep) =>
  (step.approves ?? (step.ends === 'delete' ? step.mark?.to : step.recipient))
    ?.normalize('NFKC')
    .toLowerCase()
    .replace(/^@/, '')

/** What goes out, and to whom, whatever it says. */
const outgoing = (step: WorkStep) => JSON.stringify([step.ends, nameOf(step) ?? null])

/** How many times each thing goes out. */
function tally(steps: readonly WorkStep[]) {
  const counts = new Map<string, number>()

  for (const step of steps)
    if (step.ends) counts.set(outgoing(step), (counts.get(outgoing(step)) ?? 0) + 1)

  return counts
}

/** `planned`: all that a saved request does. Nothing else goes out in its turn. */
export function effectRecord(typed: Map<string, string>, planned?: readonly WorkStep[]) {
  const allowed = planned && tally(planned)
  const gone: WorkStep[] = []
  const attempts = new Map<string, Block>()
  const interrupted = new Set<string>()
  /** The buttons that send, pay, delete or approve, pressed with nothing on the screen to say so. */
  const unseen = new Map<string, string[]>()
  /** What each delete that had a yes was about, and null when the screen did not say. */
  const erased = new Map<string, (string | null)[]>()
  /** The items of a window whose delete was answered, whatever the Bot calls them. */
  const answered = new Set<string>()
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
    textFingerprint(JSON.stringify([step.ends ?? 'save', nameOf(step), text]))

  /** What is not in the saved request, or already went out as often as it says. */
  function unplanned(steps: readonly WorkStep[]): Block | undefined {
    if (!allowed) return
    const all = tally([...gone, ...steps])
    const extra = steps.find(
      (step) => step.ends && all.get(outgoing(step))! > (allowed.get(outgoing(step)) ?? 0),
    )

    if (!extra) return

    return allowed.has(outgoing(extra))
      ? { status: 'uncertain', reason: 'already_handled' }
      : { status: 'failed', reason: 'target_changed' }
  }

  return {
    textAt,
    interrupted(steps: readonly WorkStep[], index: number, place: Place | null) {
      const step = steps[index]!

      if (terminal(step)) return
      interrupted.add(at([step], place))
      if (index > 0) interrupted.add(at(steps, place))
    },
    /** Pressed, and nobody saw what it did: it is never pressed again by guess. */
    unseen(step: WorkStep, place: Place | null, under: readonly string[] = []) {
      const names = pressedNames(step)

      if (!place) return
      for (const one of names.length ? names : under)
        unseen.set(windowKey(place), [...(unseen.get(windowKey(place)) ?? []), one])
    },
    /** Whether this presses one of those again, also by a key with the cursor on it. */
    pressedAgain(step: WorkStep, place: Place | null, focus: () => AxFacts | null | undefined) {
      const before = place && unseen.get(windowKey(place))

      if (!before) return false
      const own = pressedNames(step)
      const names = own.length ? own : namesUnder(step, focus)

      // A button is also found by part of its name, so either one may be the other cut short.
      // With no answer about the cursor, it may still be on that same button.
      return (
        !names ||
        names.some((one) => before.some((past) => past.includes(one) || one.includes(past)))
      )
    },
    /**
     * Whether this deletes again what already had a yes. Two deletes with the same name, or with
     * none, are told apart by what the screen says of each. What opened a notice is not what the
     * notice asks, even when the screen said nothing of it.
     */
    erasedBefore(step: WorkStep, place: Place | null, about: About) {
      if (step.ends !== 'delete') return false
      if (place && about && !about.notice && answered.has(windowKey(place) + about.says))
        return true
      const before = erased.get(key(step, textAt(place)))

      if (!before) return false

      return !about || before.includes(about.says) || (before.includes(null) && !about.notice)
    },
    add(
      step: WorkStep,
      place: Place | null,
      cancelled?: 'cancelled' | 'notice_unavailable',
      about: About = null,
    ) {
      if (!cancelled && place && step.step?.action === 'type_text')
        typed.set(windowKey(place), textFingerprint(step.step.args.text))
      if (!terminal(step)) return
      gone.push(step)
      const block: Block = cancelled
        ? {
            status: 'cancelled',
            ...(cancelled === 'notice_unavailable' && { reason: cancelled }),
          }
        : { status: 'uncertain', reason: 'already_handled' }
      const id = key(step, textAt(place))

      if (step.ends === 'delete' && place && about) answered.add(windowKey(place) + about.says)
      if (step.ends === 'delete' && !cancelled) {
        erased.set(id, [...(erased.get(id) ?? []), about?.says ?? null])

        return
      }
      attempts.set(id, block)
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

          if (end > index && (seen.has(id) || attempts.has(id) || erased.has(id))) break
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
      const extra = unplanned(index > 0 ? [current] : steps)

      if (extra) return extra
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
  proof?: {
    sentItem: boolean
    savedOnDesktop?: true
    askedName?: true
    answered?: boolean
    event?: boolean
    file?: FileFacts
  },
): StepReport {
  return {
    index,
    status,
    ...(reason && { reason }),
    ...(status === 'done' &&
      (proof?.event ||
        step.direct?.action === 'write_file' ||
        (saves(step) && !proof?.askedName)) && { saved: true }),
    ...(status === 'done' && step.saveAs && proof?.savedOnDesktop && { savedOnDesktop: true }),
    ...(proof?.sentItem && { sentItem: true }),
    ...(proof?.askedName && { askedName: true }),
    ...(status === 'done' && proof?.answered && { answered: true }),
    ...(proof?.file && { file: proof.file }),
    ms: Math.round(performance.now() - began),
  }
}

/**
 * The steps nobody did, as the Bot wrote them, with the way back to their app and window first. Empty when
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
  const place = before.findLastIndex((step) => appOf(step) || step.direct?.action === 'open_url')
  const app = before[place] && appOf(before[place])
  const first = steps[next]

  if (!first || appOf(first) || first.direct?.action === 'open_url') return left
  const window =
    first.direct?.action !== 'switch_window' &&
    before.slice(place + 1).findLast(({ direct }) => direct?.action === 'switch_window')?.said

  return [...(app ? [{ action: 'switch_app', app }] : []), ...(window ? [window] : []), ...left]
}
