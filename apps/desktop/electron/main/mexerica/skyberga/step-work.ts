// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 920] -- One loop decides what each step may do next. */
// Work in several steps across apps. It keeps what is left to do, waits out a pause, gives a slow
// screen time to catch up and stops only when it is done or no longer knows what happened.
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import { aimKey } from './aim.ts'
import { namesOf } from './beside.ts'
import { createBrake } from './step-brake.ts'
import { pauseFor, STEP_WATCH_MS, watchFor } from './step-evidence.ts'
import { activityOf, pickedBy, questionOf } from './step-activity.ts'
import { keyInMenu } from './menu-keys.ts'
import { withMessage } from './message-text.ts'
import {
  aimsAt,
  asApproval,
  buttonOnPage,
  keyThatEnds,
  landsOn,
  leftButton,
  mayPayAt,
  namedNow,
  namesUnder,
  pressesAnswer,
  sightNaming,
} from './approve-step.ts'
import { unsaidEffect } from './form-buttons.ts'
import { keyInNotice, writesAt } from './notice-press.ts'
import { changedBeforeSend, noteHeld, runThroughPause } from './step-held.ts'
import { answeredBy } from './page-answer.ts'
import { previewLocked } from './preview-lock.ts'
import { norm } from './named-alike.ts'
import { ASKS_MS, createDownloadQuestion, mayDownload } from './download-ask.ts'
import { savesEvent } from './calendar-event.ts'
import { isSeenStep } from './seen/seen-step.ts'
import { createUnsent } from './seen/unsent.ts'
import { createNameSteps } from './step-name.ts'
import { returnThatInvites, returnThatSends, searchReturn } from './return-question.ts'
import { openedLate, settledScreen } from './step-open.ts'
import { withWindows } from './other-windows.ts'
import { createStepPlace } from './step-place.ts'
import { bindDesktopShortcut } from './save-desktop.ts'
import { gaveUpWith, misses, refusalCheck, safariForm } from './step-retry.ts'
import { leftWhole, toldWhole, unproven } from './step-whole.ts'
import { heldTabs, refusedSend, shownAfter } from './step-tab.ts'
import {
  afterSend,
  afterStep,
  hasBody,
  hasDraft,
  inFront,
  isDraft,
  isBrowser,
  newRequest,
  NO_DRAFTS,
} from './recipient.ts'
import {
  aboutOf,
  effectRecord,
  reportedAs,
  startingReport,
  stepReport,
  stepsLeft,
} from './step-left.ts'
import { cutWork, workLookup } from './step-lookup.ts'
import { jobOf, resultRecord } from './step-result.ts'
import {
  asCalled,
  editsDraft,
  moves,
  offScreen,
  opens,
  readWorkSteps,
  saves,
  sendsOnReturn,
  shortcutAt,
  typedIn,
} from './work-step.ts'

import type { otherWindows } from './other-windows.ts'
import type { createAddressed } from './addressed.ts'
import type { DownloadAsk } from './download-ask.ts'
import type { SkybergaHold } from './hold.ts'
import type { UntoldNote } from './notes/told.ts'
import type { SkybergaSessionController } from './session-controller.ts'
import type { SkybergaWork } from './work.ts'
import type { createStepHands } from './step-hands.ts'
import type { PendingDraft } from './step-draft.ts'
import type { Sight, StepWindow } from './window-view.ts'
import type { About, StepReport, WorkReport } from './step-left.ts'
import type { Job, ResultRequest } from './step-result.ts'
import type { WorkStep } from './work-step.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'

export type { StepReport, WorkReport } from './step-left.ts'

type Deps = ReturnType<typeof createStepHands> & {
  work: Pick<SkybergaWork, 'checkpoint' | 'signal' | 'paused' | 'pausedByPerson'>
  /** The other windows of the app in front. Only where the helper knows how. */
  windows?: Pick<ReturnType<typeof otherWindows>, 'list'>
  activity?: (line: ReturnType<typeof activityOf> | null, continuous: boolean) => void
  /** Tells when the session pauses or goes on. */
  sessions: Pick<SkybergaSessionController, 'subscribe' | 'gaveUp' | 'triesAgain'>
  hold: Pick<SkybergaHold, 'wait'>
  /** Whether the person asked to pay or pointed at the button, and nothing was paid for it yet. */
  mayPay?: () => boolean
  /** Whether sending, paying and deleting are left to the person here. */
  locked?: () => boolean
  /** What Safari asks the person about a download, when it does. */
  downloadAsk?: () => Promise<DownloadAsk | null>
  /** Whether that may be read and answered where it is, about that site. */
  mayAnswer: (grant: SkybergaGrant, site?: string) => boolean
  /** The person said no to a payment. */
  declined?: () => void
  /** Who the messages not sent yet were written to. */
  addressed: ReturnType<typeof createAddressed>
  /** A job is over, however it ended. */
  over?: (job: Pick<Job, 'id' | 'grant' | 'turnId' | 'steps' | 'report' | 'absent'>) => void
  /** Told whether a step may have gone out, and before each one that nothing is known of it. */
  paid?: (sent: boolean) => void
  untoldNote?: UntoldNote
}

type Ending = Exclude<WorkReport['status'], 'running' | 'paused' | 'done'>

const RECIPIENT_POLL_MS = 100
const SCROLL_PAUSE_MS = 350
/** About how far one turn of the wheel takes a page: more than asked for would pass the control by. */
const TURN_PX = 200
const SCROLL_MAX_MS = 10 * 60_000

export function createStepWork(deps: Deps) {
  let job: Job | null = null
  const listeners = new Set<(report: WorkReport) => void>()
  const typed = new Map<string, string>()
  let effects = effectRecord(typed)
  /** The turn a saved request ran in the middle of, and what it already sent. */
  let aside: { turnId: string; effects: typeof effects } | null = null
  let session = ''
  const started = new Set<string>()
  const brake = createBrake()
  const askDownload = createDownloadQuestion(deps.downloadAsk, deps.hold, deps.mayAnswer)
  let drafts = NO_DRAFTS
  const unsent = createUnsent()
  /** The buttons the Bot said send what a page has filled in: it cannot take that back. */
  const senders = new Set<string>()
  let picked: WorkStep['selector'] = null
  const names = createNameSteps(
    (grant) => deps.nameField(grant),
    (grant) => deps.here(grant),
  )
  const pending = new Map<string, PendingDraft>()
  /** What the Bot was last shown: its next steps are meant for that window. */
  let shown: ReturnType<typeof shownAfter> | null = null
  /** The last time the person stopped the Bot or wrote to it, and the turns stopped for good. */
  const dropped = { at: -1, turns: new Set<string>() }

  /** Whether the Agent gets with this report a note it did not have. A saved request has no Agent. */
  function tellNote({ saved, report, turnId }: Job, window?: StepWindow) {
    const note = saved ? null : deps.untoldNote?.(turnId, window?.bundleId)

    if (note) report.personNote = note

    return !!note
  }

  async function perform(current: Job, signal: AbortSignal): Promise<Ending | null> {
    const attempted = effects
    /** The step the person said yes to. */
    let agreed = -1
    /** The mark of the message that yes was for. */
    let said: string | null = null
    /** What the delete just asked about was for. */
    let about: About = null
    /** Typing nobody could confirm since the last app was opened. */
    let textInDoubt = false
    const look = () => {
      const sending = current.steps[current.report.steps.length]?.ends === 'send'

      return deps
        .look(current.grant, signal, sending ? attempted.textAt : undefined)
        .catch(() => null)
    }
    const appears = (step: WorkStep, over = signal) =>
      deps.appears(step, current.grant, AbortSignal.any([signal, over]))
    // After a password the step has a place of its own: the page may have finished loading since.
    const at = current.steps[0]?.lands?.at
    const before = shown?.turnId === current.turnId ? shown.place : null
    const previous = at ? { ...at, content: null, exact: false } : before

    if (!previous) deps.readWhole(null)
    const place = createStepPlace({
      steps: current.steps,
      turnId: current.turnId,
      shown: previous,
      drafts,
      pending,
      here: () => deps.here(current.grant),
      returnTo: (window) => deps.returnTo(window, current.grant, signal),
      look,
      readWhole: deps.readWhole,
      appears,
      async wait() {
        await pauseFor(RECIPIENT_POLL_MS, signal)

        return !signal.aborted && !deps.work.paused()
      },
    })

    current.tabs = before && !at ? shown?.tabs : undefined
    current.before = before && !at ? shown?.sight : undefined
    shown = null
    for (const [index, planned] of current.steps.entries()) {
      if (signal.aborted) return 'stopped'
      const bind = () => place.of(index, true)
      const kept = await names.take(current.steps, index, current, signal)
      const desktop = await bindDesktopShortcut(current.steps, index, bind, look)
      let step = shortcutAt(current.steps[index]!, bind)
      const began = performance.now()
      const report = (
        status: StepReport['status'],
        reason?: StepReport['reason'],
        proof?: Parameters<typeof stepReport>[5],
      ) => {
        if (status === 'uncertain') attempted.interrupted(current.steps, index, place.of(index))
        current.report.steps.push(stepReport(step, index, began, status, reason, proof))
        tell(current)
      }

      if (desktop || step !== planned) {
        current.steps[index] = step
        current.report.marks = startingReport(current.id, current.steps).marks
      }
      const fail = (reason: StepReport['reason']): Ending => {
        report('failed', reason)

        return 'failed'
      }

      if (await brake.holds(current, index, previous?.content, look)) return fail('target_changed')
      // What follows was meant for the document, and the panel that asks for a name is in front.
      if (!kept || current.report.steps.at(-1)?.askedName) return fail('target_changed')
      if (current.unseen) return fail('target_changed')
      const checkRefusal = refusalCheck(current.steps, index, signal, previous)
      const scrollUntil = performance.now() + SCROLL_MAX_MS
      let retrying = false
      let scrolls = 0

      for (;;) {
        const go = await deps.work.checkpoint(current.grant, signal)

        if (!go) return 'stopped'
        // Whoever paused it may have selected something else.
        if (go.lookAgain) {
          agreed = -1
          picked = null
        }
        if (go.lookAgain && !go.dropped) current.heldAt = current.report.steps.length
        current.grant = go.grant
        if (
          step.selector?.role === 'AXSecureTextField' ||
          (step.step?.action === 'click' && step.step.args.to?.role === 'AXSecureTextField')
        )
          return fail('locked')
        const paused = go.lookAgain && !step.keepsGoing
        const still = await place.check(index, paused, retrying, go.dropped)

        if (signal.aborted) return 'stopped'
        const target = place.of(index)

        drafts = inFront(drafts, target?.window.bundleId)
        if (target && step.selector && step.step?.action === 'click') {
          const { appPid, windowId } = target.window
          const sender = JSON.stringify([appPid, windowId, norm(step.selector.redactedLabel)])

          if (step.ends === 'send' && step.mark?.what === 'form') senders.add(sender)
          else if (!step.ends && senders.has(sender)) {
            step = { ...step, ends: 'send', mark: { ends: 'send', what: 'form', to: null } }
            current.steps[index] = step
            current.report.marks = startingReport(current.id, current.steps).marks
            continue
          }
        }
        const prior = attempted.block(current.steps, index, target, textInDoubt)

        if (prior) {
          report(prior.status === 'cancelled' ? 'cancelled' : 'failed', prior.reason)

          return prior.status
        }
        if (still === 'changed') return fail('target_changed')
        // A press by its picture may send what is waiting there.
        if (isSeenStep(step.direct) && unsent.any() && unsent.in(await look()))
          return fail('locked')
        if (step.step && step.ends !== 'approve' && namesOf(step).length > 1) {
          const { role, redactedLabel } = step.selector
          const called = (await look())?.called?.(role, redactedLabel)

          if (called) {
            const now = asCalled(step, called)
            const same = isDeepStrictEqual({ ...step, called }, now)

            step = now
            current.steps[index] = now
            current.report.marks = startingReport(current.id, current.steps).marks
            if (!same) continue
          }
        }
        if (still === 'recipient') {
          const at = target ? deps.cursor(target.window) : null
          // Marked as a send with nobody named: what has the cursor says what the key does.
          const known = step.recipient
            ? null
            : (searchReturn(step, at) ?? buttonOnPage(step, at, target?.window))

          if (!known) return fail(refusedSend(current, index))
          step = known
          current.steps[index] = known
          continue
        }
        if (still === 'unreadable') {
          const after = await deps.work.checkpoint(current.grant, signal)

          if (!after) return 'stopped'
          // A pause during the reading, even one already over, is not a missing window.
          if (after.grant.generation !== current.grant.generation) continue

          return fail('screen_unavailable')
        }
        if (!opens(step) && !offScreen(step) && tellNote(current, target?.window))
          return fail('read_note')
        if (!step.ends && attempted.pressedAgain(step, target, () => deps.cursor(target!.window))) {
          report('failed', 'already_handled')

          return 'uncertain'
        }
        // With a menu open the key goes to the menu: the item marked there is what it chooses.
        const inMenu = target ? keyInMenu(step, () => deps.cursor(target.window)) : null

        if (inMenu) agreed = -1
        // A key on "Approve" says nothing of what it answers: the person does it.
        if (target && pressesAnswer(step, step.presses && deps.cursor(target.window)))
          return fail('locked')
        let seen: Sight | null = null
        const sends =
          inMenu ??
          returnThatSends(step, target?.window, deps.cursor) ??
          // A window nobody could read may have such a button.
          (await returnThatInvites(step, target?.window, deps.cursor, async () => {
            seen = await look()

            return seen?.sends?.() ?? true
          }))

        if (sends) {
          step = sends
          current.steps[index] = sends
          current.report.marks = startingReport(current.id, current.steps).marks
          continue
        }
        const message = () =>
          deps.message(step, current.grant, signal, target, current.steps[index - 1], place.form())
        const run = (action: WorkStep) =>
          runThroughPause(deps, action, current.grant, current.turnId, signal, target)

        if (still === 'up' || still === 'down') {
          if (scrolls > 7 || paused || current.grant.mode !== 'act') return fail('target_changed')
          const amount = Math.min(10, Math.max(1, Math.ceil(place.gap() / TURN_PX)))
          const scroll = { action: 'window_scroll', direction: still, amount }
          const { outcome } = await run(readWorkSteps([scroll])![0]!)

          if (!outcome.ok && outcome.reason !== 'unconfirmed') return fail('target_changed')
          scrolls++
          retrying = false
          await pauseFor(SCROLL_PAUSE_MS, signal)
          continue
        }
        if (step.ends === 'approve' || step.lands) {
          // After the yes it is looked at once: what was shown must still be there.
          const sight = await sightNaming(step, look, deps.work.paused, signal, agreed === index)
          const named = sight && namedNow(step, sight)
          const after = await deps.work.checkpoint(current.grant, signal)

          if (!after) return 'stopped'
          if (after.lookAgain) continue
          if (!sight) return fail('screen_unavailable')
          // The yes was to the name in the question and to no other.
          if (
            !named ||
            !landsOn(step, sight) ||
            (agreed === index && !isDeepStrictEqual(named, step))
          )
            return fail('target_changed')
          step = named
          current.steps[index] = named
        }
        // No question either: a yes would change nothing.
        if (step.ends && (deps.locked ?? previewLocked)()) return fail('locked')
        const has: { cursor: ReturnType<Deps['cursor']> } = { cursor: null }
        const named = () =>
          target
            ? namesUnder(step, () => {
                has.cursor = deps.cursor(target.window)

                return has.cursor
              })
            : []
        // One reading may go unanswered, and a key nobody knows the place of is not pressed.
        const under = await watchFor(named, signal)

        if (signal.aborted) return 'stopped'
        if (!under) return fail('locked')
        const at = has.cursor

        if (leftButton(step, at)) return fail('target_changed')
        const page = !!target && isBrowser(target.window.bundleId ?? '')
        const inNotice = at && !writesAt(at, page) ? keyInNotice(step, at, await look()) : null

        if (inNotice && !inNotice.step) return fail('target_changed')
        const written = hasDraft(drafts) || (page && (await mayPayAt(at, look)))
        const ending = inNotice?.step ?? keyThatEnds(step, at, { written, page })

        if (ending) {
          agreed = -1
          step = ending
          current.steps[index] = ending
          current.report.marks = startingReport(current.id, current.steps).marks
          continue
        }
        const onPage = page && hasDraft(drafts)
        const button = async (role: string, label: string) => {
          const sight = await look()
          const aim = sight?.aim?.(role, label)

          // Not read, or one of many: it may be the one that sends.
          return !sight || aim === 'many' ? { role: 'AXButton', name: '' } : (aim ?? null)
        }

        // It may be the one that sends what was filled in: the Bot says which, and then it is asked.
        if (onPage && (await unsaidEffect(step, button))) return fail('effect_unknown')
        const chosen = aimsAt(step, at)

        // The question says what the screen shows, and the yes is for that alone.
        if (chosen && (agreed !== index || step.under !== undefined)) {
          const sight = await look()

          if (!sight) return fail('screen_unavailable')
          const aim = sight.aim?.(chosen.role, chosen.label)

          if (!aim || aim === 'many') return fail('target_changed')
          const { kind } = questionOf(
            { ...step, aim },
            { window: target?.window, checkout: sight.checkout, body: hasBody(drafts) },
          )

          if (unproven(step, aim, kind === 'pay')) return fail('target_changed')
          if (agreed === index && aimKey(aim) !== aimKey(step.aim)) return fail('target_changed')
          step = { ...step, aim }
          current.steps[index] = step
        }
        if (step.ends === 'send' && agreed === index) {
          const { mark, message: currentMessage } = await message()

          if (said !== null && process.platform === 'win32' && typeof currentMessage !== 'string')
            return fail('target_changed')

          if (mark !== said) {
            const after = await deps.work.checkpoint(current.grant, signal)

            if (!after) return 'stopped'
            if (after.lookAgain) continue
            if (mark === null) return fail('target_changed')
            // The person changed it while it was asked: the question now is about the new one.
            place.rewritten(mark)
            agreed = -1
            continue
          }
        }
        if (step.ends && agreed !== index) {
          const sending = { paused, signal, place: target }

          if (step.ends === 'send' && (await changedBeforeSend(deps, current, index, sending))) {
            const after = await deps.work.checkpoint(current.grant, signal)

            if (!after) return 'stopped'
            if (after.lookAgain) continue

            return fail('target_changed')
          }
          const on =
            step.ends === 'delete' && !step.selector && picked
              ? (await look())?.aim?.(picked.role, picked.redactedLabel)
              : null

          about = aboutOf(on ?? step.aim, !!on)
          if (attempted.erasedBefore(step, target, about)) {
            report('failed', 'already_handled')

            return 'uncertain'
          }
          const question = questionOf(step, {
            window: target?.window,
            picked: on && on !== 'many' ? on.name : null,
            checkout: place.checked()?.checkout,
            body: hasBody(drafts),
            people: (sure) => (target ? deps.addressed.at(target.window, sure) : []),
          })

          if (question.kind === 'pay' && deps.mayPay?.() === false) return fail('locked')
          const shown = await message()

          // The form of one field goes only with all of it in the question: else the person presses it.
          if (place.form() && shown.mark === null) return fail('locked')
          if (
            process.platform === 'win32' &&
            question.kind === 'send' &&
            (question.what === 'message' ||
              (hasBody(drafts) && !!question.to && question.what !== 'form')) &&
            typeof shown.message !== 'string'
          )
            return fail('target_changed')

          // A yes is for what the question shows: what it cannot show is left to the person.
          if (question.kind === 'send' && shown.partial) return fail('locked')
          const held = await deps.hold.wait(current.grant, withMessage(question, shown), signal)

          if (!held) return 'stopped'
          // Continue asks again, but only after the place is looked at again.
          if (held === 'interrupted') continue
          if (held === 'cancelled' && question.kind === 'pay') deps.declined?.()
          if (held === 'cancelled' || held === 'notice_unavailable') {
            attempted.add(step, target, held, about)
            delete current.tabs?.wrote
            report('cancelled', held === 'notice_unavailable' ? held : undefined)

            return 'cancelled'
          }
          current.grant = held.grant
          agreed = index
          said = shown.mark
          // Answering takes a while: the place is looked at again right before the step.
          continue
        }
        const { generation } = current.grant

        deps.paid?.(true)
        current.tried = index
        const { outcome, sent, savedOnDesktop, tab, another, askedName, unseen } = await run(step)

        current.unseen = unseen
        deps.paid?.(sent)
        if (!sent) delete current.tried
        if (sent && !askedName) attempted.add(step, target, undefined, about)
        // A form with no text yet was asked about with no names: nobody saw them.
        if (
          sent &&
          step.ends === 'send' &&
          target &&
          (step.mark?.what !== 'form' || hasBody(drafts))
        )
          deps.addressed.sent(target.window, false)
        if (sent && moves(step)) picked = outcome.ok ? pickedBy(step) : null
        if (sent) names.sent(step, target?.window.bundleId)
        if (sent && !offScreen(step))
          current.tabs = heldTabs(step, tab, current.tabs, outcome, generation)
        // A name is not a draft: nothing of it waits to be sent.
        if (sent && !step.ends && !step.name && !offScreen(step)) {
          place.written(step, outcome.ok, tab)
          drafts = afterStep({ ...drafts, site: target?.window.site }, step)
          if (isDraft(step) && !drafts.finding) {
            const window = target?.window

            unsent.typed(window && { ...window, site: window.site ?? deps.siteIn(window) }, tab)
          }
          if (target) deps.addressed.typed(step, target.window)
        }

        const event =
          sent && target
            ? await savesEvent(
                step,
                seen,
                look,
                () => deps.cursor(target.window),
                async () => (await run(step)).sent,
                signal,
              )
            : null

        if (signal.aborted && sent) report('uncertain')
        if (signal.aborted) return 'stopped'
        if (step.keepsGoing && performance.now() < scrollUntil) {
          const after = await deps.work.checkpoint(current.grant, signal)

          if (!after) return 'stopped'
          // A pause cuts the scroll in course, which is not the end of the page.
          if (outcome.ok || after.grant.generation !== generation) {
            await pauseFor(SCROLL_PAUSE_MS, signal)
            continue
          }
        }
        if (event !== null) {
          if (!event) current.report.unsaved = true
          report(event ? 'done' : 'unconfirmed', undefined, { sentItem: false, event })
          await place.settle(index, event)
          break
        }
        const sentItem =
          sent &&
          step.ends === 'send' &&
          (outcome.ok || outcome.reason === 'unconfirmed') &&
          (await place.sentItem(attempted.textAt(target)))

        const isForm = sent && step.ends === 'send' && step.mark?.what === 'form'
        const responds = () => answeredBy(look, place.checked(), typedIn(current.steps), signal)
        const answered =
          isForm && !outcome.ok && outcome.reason === 'unconfirmed' && (await responds())

        if (
          outcome.ok ||
          sentItem ||
          answered ||
          (step.keepsGoing && outcome.reason === 'unconfirmed')
        ) {
          if (step.ends === 'send') {
            drafts = afterSend(drafts, step, sentItem)
            if (!drafts.waiting.size) unsent.clear()
          }
          if (sentItem && target) deps.addressed.sent(target.window, true)
          report('done', undefined, { sentItem, savedOnDesktop, askedName, answered })
          // Told as done already: only what the page says is still to come.
          if (isForm && !answered && (await responds())) {
            current.report.steps.at(-1)!.answered = true
            tell(current)
          }
          if (opens(step)) textInDoubt = false
          await place.settle(index)
          break
        }
        const { reason } = outcome

        if (sent && reason === 'unconfirmed' && opens(step)) {
          const opened = await openedLate(deps, look, current, step, signal)

          if (opened === 'stopped') return 'stopped'
          if (opened) {
            report('done')
            textInDoubt = false
            await place.settle(index)
            break
          }
        }
        if (!sent) {
          const after = await deps.work.checkpoint(current.grant, signal)

          if (!after) return 'stopped'
          // A pause cut it before anything was sent, so it is still the next step.
          if (after.grant.generation !== generation) continue
          current.grant = after.grant
          if (reason === 'target_changed' && (another || (await place.gone(index))))
            return fail('target_changed')
          // Refused by the executor before it wrote anything: a slow computer, or a mark not drawn.
          const failure = await checkRefusal(reason, { place: target, look, appears })

          if (!failure) {
            retrying = true
            continue
          }
          current.refused = { step, window: target?.window }

          return fail(failure)
        }
        if (step.step?.action === 'type_text') textInDoubt = true
        if (step.step?.action === 'type_text' && step.step.args.replace) {
          attempted.interrupted(current.steps, index, target)
          report('uncertain', 'unconfirmed')

          return 'uncertain'
        }
        if (reason === 'unconfirmed' && !step.ends && !opens(step) && !saves(step)) {
          if (step.step?.action === 'type_text' || editsDraft(step))
            attempted.interrupted(current.steps, index, target)
          attempted.unseen(step, target, under)
          report('unconfirmed')
          await place.settle(index, false)
          break
        }
        attempted.unseen(step, target, under)
        report('uncertain', reason)

        return 'uncertain'
      }
    }

    return null
  }

  async function finish(current: Job, signal: AbortSignal) {
    const ending = await perform(current, signal).catch((): Ending => 'uncertain')
    // Esc during the question also pauses: the answer does not wait for Continue.
    const go = deps.work.paused() ? null : await deps.work.checkpoint(current.grant, signal)
    let asked = false
    const ask = async () => {
      if (!go || asked || ending === 'cancelled' || signal.aborted) return false
      const answer = await askDownload(go.grant, current.turnId, signal)

      if (answer?.grant) {
        go.grant = answer.grant
        current.grant = answer.grant
      }
      if (answer?.download) current.report.download = answer.download
      if (answer?.asksPerson) current.report.asksPerson = true
      asked = answer !== null

      return asked
    }
    const look = () => (go ? deps.look(go.grant, signal).catch(() => null) : Promise.resolve(null))
    // Safari shows no page while it asks.
    const view = async () => {
      const seen = await look()

      return seen || !current.steps.length || !(await ask()) ? seen : watchFor(look, signal)
    }
    const began = performance.now()

    if (current.report.steps.some(({ status }) => status !== 'done')) await ask()
    const watchMs = !ending && current.steps.length ? STEP_WATCH_MS : 0
    let seen =
      go && (await watchFor(view, signal, { watchMs }).then(settledScreen(current, view, signal)))

    if (seen && !asked && mayDownload(current, seen)) {
      const left = ASKS_MS - (performance.now() - began)

      seen = await watchFor(
        async () => {
          const next = await view()

          seen = next ?? seen

          return asked ? { seen } : null
        },
        signal,
        { watchMs: left },
      ).then((end) => (end ?? { seen }).seen)
    }
    const sight = seen && (await leftWhole(seen, current.tabs?.wrote, view, deps.readWhole))
    const lost = sight && (!current.steps.length || misses(sight, current.refused))
    const told = lost ? await toldWhole(sight, view, deps.readWhole) : sight

    if (told) {
      // A cut tells why a step was refused. After a send that may have gone out, or one the person
      // cancelled, being told the page is too long would have them send it again.
      const shownNow = await withWindows(told, deps.windows?.list)
      const { cut, ...screen } = shownNow

      current.report.screen = ending === 'failed' && cut ? shownNow : screen
      if (!current.report.personNote) tellNote(current, told.window)
    }
    if (sight?.event === 'plain' || sight?.event === 'editor') current.report.unsaved = true
    if (sight) shown = shownAfter(sight, current, safariForm(sight))
    const { report } = current
    const last = report.steps.at(-1)
    const { reason } = last ?? {}
    const sought = last && current.steps[last.index]?.selector

    if (ending === 'failed' && sought && (reason === 'target_changed' || reason === 'not_found')) {
      const cause = told?.cause?.(sought.role, sought.redactedLabel)

      if (cause) last.cause = cause
    }

    // Told by the step itself: the Agent goes on from the panel, and nothing is missing.
    const named = report.steps.at(-2)?.askedName || current.unseen
    const missing =
      ending === 'failed' && reason && !named && !asked && gaveUpWith(reason, current.refused, told)

    if (go && missing) deps.sessions.gaveUp(go.grant, missing)
    current.absent = missing === 'target_not_found'
    report.status = ending ?? (signal.aborted ? 'stopped' : 'done')
    // What was still to come was written for a page that nobody had seen.
    report.left = current.unseen ? [] : stepsLeft(current.steps, report.steps, report.status)
    report.failures = brake.over(report, current.steps, !!current.refused, sight?.content)
    deps.over?.(current)
    tell(current)
  }

  const reported = ({ report }: Job) => reportedAs(report, deps.work.paused())

  function tell(current: Job) {
    if (current !== job) return
    const next = current.steps[current.report.steps.length]

    deps.activity?.(
      current.report.status === 'running' ? activityOf(next) : null,
      next?.keepsGoing ?? false,
    )
    for (const listener of listeners) listener(reported(current))
  }
  deps.sessions.subscribe((snapshot) => {
    if (job?.report.status === 'running') tell(noteHeld(job, snapshot))
  })

  return {
    current: () => job && reported(job),
    /** Null for a session that is over: its work may still be winding down. */
    onBar: (sessionId?: string) =>
      job?.grant.sessionId === sessionId && job
        ? jobOf(job.steps, job.report, job.receiptId)
        : null,
    result: (request: ResultRequest) => resultRecord(job, request),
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
      messageId?: string,
      /** All that goes out in this turn, when it is a saved request. */
      planned?: readonly WorkStep[],
    ) {
      if (job?.id === id)
        return job.grant.sessionId === grant.sessionId && job.turnId === turnId
          ? reported(job)
          : null
      if (session === grant.sessionId && (started.has(id) || (job && asked < job.asked)))
        return null
      if (job?.report.status === 'running' && job.turnId === turnId) return null
      const ended = deps.work.signal(grant.sessionId)

      if (!ended) return null
      if (session !== grant.sessionId) {
        session = grant.sessionId
        picked = null
        started.clear()
        typed.clear()
        senders.clear()
        drafts = NO_DRAFTS
        unsent.clear()
        pending.clear()
        effects = effectRecord(typed, planned)
        aside = null
      }
      const previous = job

      deps.turn?.(turnId)
      brake.turn(turnId)
      const front: StepWindow | null = deps.here(grant)

      drafts = inFront(drafts, front?.bundleId)
      // The person may have gone to another app: what is read of the steps starts from there.
      if (previous && previous.turnId !== turnId) drafts = newRequest(drafts)
      const read = sendsOnReturn(asSaid, drafts, front?.bundleId)
      const steps = planned ? read.map(asApproval) : read

      started.add(id)
      previous?.abort.abort()
      // Only the person can ask for the same send again.
      if (previous && previous.turnId !== turnId) {
        if (planned && previous.grant.sessionId === grant.sessionId)
          aside ??= { turnId: previous.turnId, effects }
        effects = aside?.turnId === turnId ? aside.effects : effectRecord(typed, planned)
        if (!planned) aside = null
        picked = null
      }
      const abort = new AbortController()
      const lookupClosed = dropped.turns.has(turnId)

      // A stop can get here before the steps it was meant for.
      if (asked <= dropped.at || lookupClosed) abort.abort()
      const next: Job = {
        id,
        receiptId: randomUUID(),
        asked,
        turnId,
        messageId,
        grant,
        steps,
        saved: !!planned,
        abort,
        lookupClosed,
        report: startingReport(id, steps),
        finished: Promise.resolve(),
      }

      next.finished = (previous?.finished ?? Promise.resolve()).then(() =>
        finish(next, AbortSignal.any([ended, abort.signal])),
      )
      job = next
      if (previous?.turnId === turnId) deps.sessions.triesAgain(grant)
      tell(next)

      return reported(next)
    },
    /** For steps asked for on this computer: later than all the server asked, and never in its way. */
    lastAsked: () => Math.max(dropped.at + 1, job?.asked ?? 0),
    /** The person stopped the Bot or wrote something new: what is left is not wanted as it was. */
    drop({ at, turnId }: { at?: number; turnId?: string } = {}) {
      if (turnId !== undefined) dropped.turns = new Set([...dropped.turns, turnId].slice(-20))
      else dropped.at = Math.max(dropped.at, at ?? -1)

      return cutWork(job, { at, turnId })
    },
    ...workLookup(() => job, reported),
  }
}

export type SkybergaStepWork = ReturnType<typeof createStepWork>
