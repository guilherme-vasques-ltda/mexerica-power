// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 420] -- One loop decides what each step may do next. */
// Work in several steps across apps. It keeps what is left to do, waits out a pause, gives a slow
// screen time to catch up and stops only when it is done or no longer knows what happened.
import { pauseFor } from './step-evidence.ts'
import { createStepPlace, opens } from './step-place.ts'
import { afterStep, NO_DRAFTS } from './recipient.ts'
import { stepsLeft } from './step-left.ts'
import { saves, sendsOnReturn } from './work-step.ts'

import type { EndingKind, SkybergaHold } from './hold.ts'
import type { SkybergaSessionController } from './session-controller.ts'
import type { SkybergaWork } from './work.ts'
import type { SurfaceIdentity } from './safety-gate.ts'
import type { Place } from './step-place.ts'
import type { Sight, WindowView } from './window-view.ts'
import type { WorkMark, WorkStep } from './work-step.ts'
import type { ToolOutcome, ToolRefusal } from '../../skyberga/live/live-transport.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'

/** `sent`: the action left for the window, whatever could be seen of it afterwards. */
export type StepResult = { outcome: ToolOutcome; sent: boolean }
/** `recipient_unknown`: the window did not say it was who the message is for. */
type StepReason = ToolRefusal | 'recipient_unknown'
export type StepReport = {
  index: number
  status: 'done' | 'unconfirmed' | 'failed' | 'uncertain' | 'cancelled'
  reason?: StepReason
  /** The app showed that the document was saved. Nothing else here says so. */
  saved?: true
  /** How long it took, with any wait, pause or countdown in it. */
  ms: number
}
export type WorkReport = {
  work: string
  status: 'running' | 'paused' | 'done' | 'failed' | 'uncertain' | 'cancelled' | 'stopped'
  steps: StepReport[]
  total: number
  /** The steps that matter to the person, also the ones still to come. */
  marks: ({ index: number } & WorkMark)[]
  /** What nobody did, ready to be sent again. */
  left: Record<string, unknown>[]
  /** The window in front once it ended. */
  screen: WindowView | null
}

type Deps = {
  work: Pick<SkybergaWork, 'checkpoint' | 'signal' | 'paused'>
  /** Tells when the session pauses or goes on. */
  sessions: Pick<SkybergaSessionController, 'subscribe'>
  hold: Pick<SkybergaHold, 'wait'>
  run: (
    step: WorkStep,
    grant: SkybergaGrant,
    turnId: string,
    signal: AbortSignal,
    place: Place | null,
  ) => Promise<StepResult>
  /** The window in front, or null while there is none that may be worked on. */
  here: (grant: SkybergaGrant) => SurfaceIdentity | null
  /** Waits for the control a step names to show up. False when it never did. */
  appears: (step: WorkStep, grant: SkybergaGrant, signal: AbortSignal) => Promise<boolean>
  look: (grant: SkybergaGrant, signal: AbortSignal) => Promise<Sight | null>
}

type Job = {
  id: string
  turnId: string
  grant: SkybergaGrant
  steps: readonly WorkStep[]
  report: WorkReport
  abort: AbortController
  finished: Promise<void>
}
type Ending = Exclude<WorkReport['status'], 'running' | 'paused' | 'done'>

/** Nothing was sent and the screen may only be late: a page still loading, an app coming up. */
const MAY_BE_LATE: ReadonlySet<ToolRefusal> = new Set([
  'target_changed',
  'not_found',
  'screen_unavailable',
  'person_busy',
  'live_paused',
])
/** A browser that just opened takes this long to accept what is typed. Each try checks it all again. */
const LATE_MS = 6000
const LATE_POLL_MS = 250
const RECIPIENT_POLL_MS = 100
const SCROLL_PAUSE_MS = 350
const SCROLL_MAX_MS = 10 * 60_000

const same = <T>(values: readonly T[]): T | null =>
  values.every((value) => value === values[0]) ? (values[0] ?? null) : null

export function createStepWork(deps: Deps) {
  let job: Job | null = null
  const listeners = new Set<(report: WorkReport) => void>()
  /** The last text typed, and the sends nobody could confirm: neither is ever sent twice. */
  let typed = ''
  let doubtful = new Set<string>()
  let session = ''
  /** Text typed and not sent since, so the next button there may send it. */
  let drafts = NO_DRAFTS
  /** What the Bot was last shown: its next steps are meant for that window. */
  let shown: { turnId: string; place: Place } | null = null
  /** The last time the person stopped the Bot or wrote to it, and the turns stopped for good. */
  const dropped = { at: -1, turns: new Set<string>() }

  const sendKey = (step: WorkStep) => JSON.stringify([step.direct, step.selector, step.step, typed])

  async function perform(current: Job, signal: AbortSignal): Promise<Ending | null> {
    const cleared = new Set<EndingKind>()
    /** Typing nobody could confirm since the last app was opened. */
    let textInDoubt = false
    const look = () => deps.look(current.grant, signal).catch(() => null)
    const place = createStepPlace({
      steps: current.steps,
      shown: shown?.turnId === current.turnId ? shown.place : null,
      drafts,
      here: () => deps.here(current.grant),
      look,
      appears: (step) => deps.appears(step, current.grant, signal),
      async wait() {
        await pauseFor(RECIPIENT_POLL_MS, signal)

        return !signal.aborted && !deps.work.paused()
      },
    })

    shown = null
    for (const [index, step] of current.steps.entries()) {
      const began = performance.now()
      const report = (status: StepReport['status'], reason?: StepReason) => {
        const ms = Math.round(performance.now() - began)

        const saved = status === 'done' && saves(step)

        current.report.steps.push({
          index,
          status,
          ...(reason && { reason }),
          ...(saved && { saved }),
          ms,
        })
        tell(current)
      }

      if (step.ends && (textInDoubt || doubtful.has(sendKey(step)))) {
        report('failed', textInDoubt ? 'unconfirmed' : 'already_handled')

        return 'uncertain'
      }
      const lost = place.lost(index)
      const changed = (): Ending => {
        report('failed', 'target_changed')

        return 'failed'
      }
      let lateUntil = 0
      const scrollUntil = performance.now() + SCROLL_MAX_MS

      for (;;) {
        const go = await deps.work.checkpoint(current.grant, signal)

        if (!go) return 'stopped'
        current.grant = go.grant
        if (lost) return changed()
        const still = await place.check(index, go.lookAgain && !step.keepsGoing)

        if (signal.aborted) return 'stopped'
        if (still === 'changed') return changed()
        if (still === 'recipient') {
          report('failed', 'recipient_unknown')

          return 'failed'
        }
        if (still === 'unreadable') {
          const after = await deps.work.checkpoint(current.grant, signal)

          if (!after) return 'stopped'
          // A pause during the reading, even one already over, is not a missing window.
          if (after.grant.generation !== current.grant.generation) continue
          report('failed', 'screen_unavailable')

          return 'failed'
        }
        if (step.ends && !cleared.has(step.ends)) {
          const kind = step.ends
          const marks = current.steps
            .slice(index)
            .flatMap(({ mark }) => (mark?.ends === kind ? [mark] : []))
          const held = await deps.hold.wait(
            current.grant,
            {
              kind,
              count: marks.length,
              what: same(marks.map(({ what }) => what)) ?? 'other',
              to: same(marks.map(({ to }) => to)),
            },
            signal,
          )

          if (!held) return 'stopped'
          if (held === 'cancelled') {
            report('cancelled')

            return 'cancelled'
          }
          current.grant = held.grant
          cleared.add(kind)
        }
        const { generation } = current.grant
        const { outcome, sent } = await deps.run(
          step,
          current.grant,
          current.turnId,
          signal,
          place.of(index),
        )

        if (sent) drafts = afterStep(drafts, step)

        if (signal.aborted) {
          if (sent) report('uncertain')
          if (sent && step.ends) doubtful.add(sendKey(step))

          return 'stopped'
        }
        if (step.keepsGoing && performance.now() < scrollUntil) {
          const after = await deps.work.checkpoint(current.grant, signal)

          if (!after) return 'stopped'
          // A pause cuts the scroll in course, which is not the end of the page.
          if (outcome.ok || after.grant.generation !== generation) {
            await pauseFor(SCROLL_PAUSE_MS, signal)
            continue
          }
        }
        if (outcome.ok || (step.keepsGoing && outcome.reason === 'unconfirmed')) {
          report('done')
          if (opens(step)) textInDoubt = false
          if (step.step?.action === 'type_text') typed = step.step.args.text
          await place.settle(index)
          break
        }
        const { reason } = outcome

        if (!sent || opens(step)) {
          const after = await deps.work.checkpoint(current.grant, signal)

          if (!after) return 'stopped'
          // A pause cut it before anything was sent, so it is still the next step.
          if (after.grant.generation !== generation) continue
          current.grant = after.grant
          if (reason === 'target_changed' && (await place.gone(index))) return changed()
          // Refused by the executor before it wrote anything: a slow computer, or a mark not drawn.
          if (!sent && (MAY_BE_LATE.has(reason) || reason === 'failed')) {
            lateUntil ||= performance.now() + LATE_MS
            await pauseFor(LATE_POLL_MS, signal)
            if (performance.now() < lateUntil && (await deps.appears(step, current.grant, signal)))
              continue
          }
          report('failed', reason)

          return 'failed'
        }
        if (step.step?.action === 'type_text') {
          typed = step.step.args.text
          textInDoubt = true
        }
        if (reason === 'unconfirmed' && !step.ends) {
          report('unconfirmed')
          await place.settle(index)
          break
        }
        if (step.ends) doubtful.add(sendKey(step))
        report('uncertain', reason)

        return 'uncertain'
      }
    }

    return null
  }

  async function finish(current: Job, signal: AbortSignal) {
    const ending = await perform(current, signal).catch((): Ending => 'uncertain')
    // Esc during the countdown also pauses: the answer does not wait for Continue.
    const go = deps.work.paused() ? null : await deps.work.checkpoint(current.grant, signal)

    const sight = go && (await deps.look(go.grant, signal).catch(() => null))

    if (sight) {
      const { screen, window, content } = sight

      current.report.screen = screen
      shown = { turnId: current.turnId, place: { window, content } }
    }
    const { report } = current

    report.status = ending ?? 'done'
    report.left = stepsLeft(current.steps, report.steps, report.status)
    tell(current)
  }

  const reported = ({ report }: Job): WorkReport =>
    structuredClone(
      report.status === 'running' && deps.work.paused() ? { ...report, status: 'paused' } : report,
    )

  function tell(current: Job) {
    if (current !== job) return
    for (const listener of listeners) listener(reported(current))
  }
  deps.sessions.subscribe(() => {
    if (job?.report.status === 'running') tell(job)
  })

  return {
    current: () => job && reported(job),
    subscribe(listener: (report: WorkReport) => void) {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
      }
    },
    /**
     * Starts the steps, or returns the same work when the request is repeated. A new request from
     * the person takes the place of what was left. Null while this turn's work is still running.
     * `asked` is when the server got the request, on the same clock as `drop`.
     */
    start(
      grant: SkybergaGrant,
      turnId: string,
      id: string,
      asSaid: readonly WorkStep[],
      asked = Infinity,
    ) {
      if (job?.id === id) return reported(job)
      if (job?.report.status === 'running' && job.turnId === turnId) return null
      const ended = deps.work.signal(grant.sessionId)

      if (!ended) return null
      if (session !== grant.sessionId) {
        session = grant.sessionId
        typed = ''
        drafts = NO_DRAFTS
        doubtful = new Set()
      }
      const previous = job
      const steps = sendsOnReturn(asSaid, drafts)

      previous?.abort.abort()
      // Only the person can ask for the same send again.
      if (previous && previous.turnId !== turnId) doubtful = new Set()
      const abort = new AbortController()

      // A stop can get here before the steps it was meant for.
      if (asked <= dropped.at || dropped.turns.has(turnId)) abort.abort()
      const next: Job = {
        id,
        turnId,
        grant,
        steps,
        abort,
        report: {
          work: id,
          status: 'running',
          steps: [],
          total: steps.length,
          marks: steps.flatMap(({ mark }, index) => (mark ? [{ index, ...mark }] : [])),
          left: [],
          screen: null,
        },
        finished: Promise.resolve(),
      }

      next.finished = (previous?.finished ?? Promise.resolve()).then(() =>
        finish(next, AbortSignal.any([ended, abort.signal])),
      )
      job = next
      tell(next)

      return reported(next)
    },
    /** The person stopped the Bot or wrote something new: what is left is not wanted as it was. */
    drop({ at, turnId }: { at?: number; turnId?: string } = {}) {
      dropped.at = Math.max(dropped.at, at ?? -1)
      if (turnId !== undefined) dropped.turns = new Set([...dropped.turns, turnId].slice(-20))
      job?.abort.abort()
    },
    /** The report once the work ends, or how far it got when `ms` is up. */
    async wait(id: string, ms: number): Promise<WorkReport | null> {
      const current = job

      if (current?.id !== id) return null
      const timer = new AbortController()

      await Promise.race([current.finished, pauseFor(ms, timer.signal)])
      timer.abort()

      return reported(current)
    },
  }
}

export type SkybergaStepWork = ReturnType<typeof createStepWork>
