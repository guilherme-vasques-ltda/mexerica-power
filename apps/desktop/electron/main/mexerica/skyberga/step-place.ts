// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 516] -- Where a step belongs is one decision, read in one place. */
// Where work in several steps belongs. The person may open another app or another conversation at
// any moment, and buttons there have the same names: a step only lands where the ones before it were.
import { appearedInSentItems, draftForShortcut } from './step-draft.ts'
import { paysNow } from './pay-labels.ts'
import { oneField, strayed } from './one-field.ts'
import { hasBody, isBody, isDraft, recipientOf } from './recipient.ts'
import { sameSurface } from './safety-gate.ts'
import { showsSaved } from './step-evidence.ts'
import {
  followed,
  goesOnIn,
  openedOrigin,
  reader,
  readingAfter,
  refreshedForm,
  safariForm,
  settledPage,
} from './step-retry.ts'
import { nearer } from './out-of-view.ts'
import { wholeFor } from './step-whole.ts'
import { filled, otherTab, placeFrom } from './step-tab.ts'
import { sameWindow } from './window-view.ts'
import { editsDraft, goesOut, moves, needsPlace, offScreen, opens } from './work-step.ts'

import type { Sight, StepWindow } from './window-view.ts'
import type { Drafts } from './recipient.ts'
import type { Way } from './out-of-view.ts'
import type { WorkStep } from './work-step.ts'
import type { DraftCheck, PendingDraft, Sending } from './step-draft.ts'

/** The window the steps are in. `content` is what it has to show still, when that matters. */
export type Place = {
  window: StepWindow
  content: string | null
  draft?: DraftCheck | null
  tab?: string
}

const atWindow = (window: StepWindow | null) => window && { window, content: null }

export type Shown = Place & {
  form?: string | null
  exact?: boolean
  /** The same content without the buttons of Safari itself, and how many they were. */
  beside?: Sight['beside']
  /** The same content without the text of the message about to go, which is asked about by itself. */
  besideText?: string | null
}

/**
 * A button that sends, pays or deletes goes on when Safari itself only renamed its buttons or showed
 * one more, such as Share, as it does once a page has loaded. A notice brings a text, or more than one
 * button. The page is the same, word for word, and what the yes was for is compared again after this.
 */
const onlyLoaded = ({ step, ends }: WorkStep, sight: Sight, place: Shown) =>
  !!ends &&
  step?.action === 'click' &&
  !!place.beside &&
  place.beside.rest === sight.beside?.rest &&
  Math.abs(place.beside.buttons - sight.beside.buttons) < 2 &&
  !!sight.tab &&
  sight.tab === place.tab

/** The text of the message waiting on a page, after another step typed there. */
const bodyAfter = (step: WorkStep, confirmed: boolean, earlier?: PendingDraft) =>
  isBody(step)
    ? { body: confirmed ? step : null }
    : { body: earlier?.body, ...(earlier?.mark && { mark: earlier.mark }) }

/**
 * The person wrote something else in the message while it was asked about, and nothing else changed:
 * its text is read again after this, and another one is asked about again.
 */
const onlyText = ({ ends }: WorkStep, sight: Sight, place: Shown, body?: WorkStep | null) =>
  ends === 'send' &&
  !!body &&
  !!place.besideText &&
  place.besideText === sight.besideText?.(body) &&
  !otherTab(place.tab, sight.tab)

type Deps = {
  steps: readonly WorkStep[]
  turnId: string
  /** The window the Bot was last shown, when these steps come from it. */
  shown: Parameters<typeof placeFrom>[0] | null
  /** Text left by earlier calls, and not sent since. */
  drafts: Drafts
  pending: Map<string, PendingDraft>
  here: () => StepWindow | null
  returnTo?: (window: StepWindow) => Promise<boolean>
  look: () => Promise<Sight | null>
  readWhole?: (window: StepWindow | null) => void
  appears: (step: WorkStep) => Promise<boolean>
  /** False once there is no point in waiting. */
  wait: () => Promise<boolean>
}

export function createStepPlace({
  steps,
  turnId,
  shown,
  drafts,
  pending,
  here,
  returnTo,
  look,
  readWhole,
  appears,
  wait,
}: Deps) {
  let place: Shown | null = shown && placeFrom(shown)
  /** Nothing says yet what this window shows, or the last step may still be changing it. */
  let unsettled = place === null || !!steps[0]?.lands
  /** What typing leaves as it is, since the first text of a send still to come. */
  let around: string | null = null
  let firstForm: string | null = null
  let sending: Sending | null = null
  /** What a send was checked against, to tell what its page showed only afterwards. */
  let checked: Sight | null = null
  /** The form of one field the send at hand takes, for its question to show. */
  let form: Awaited<ReturnType<typeof oneField>> = null
  /** How far the control of a step was from view when the page was last scrolled for it. */
  let away: (Way & { index: number }) | null = null
  /** Whether the window is read whole only for the click at hand. */
  let further = false
  const app = (window: StepWindow) => window.bundleId || String(window.appPid)
  const edge = (window: StepWindow) => process.platform === 'win32' && window.bundleId === 'msedge'
  const afterTyping = (index: number) => steps.slice(index).find(moves)

  /** Whether this step sends, or types what is about to be sent. */
  const feeds = (index: number) => needsPlace(afterTyping(index))

  /** The reading after the last step, when it is still to be made. */
  let unread: (() => Promise<boolean>) | null = null
  const read = reader(look, wait)
  /** Typing left this step with no known place: what is open now may be somewhere else. */
  const lost = (index: number) =>
    !opens(steps[index]!) && !unsettled && feeds(index) && !place?.content

  /** Where the page goes to bring the control of this step into view, when it is out of it. */
  const towards = (index: number, sight: Sight) => {
    const to = sight.scrollTo?.(steps[index]!)
    console.log('VOLTA', sight.longer, JSON.stringify(to), JSON.stringify(away))

    if (!to) return
    // The page did not bring it any nearer.
    if (away?.index === index && !nearer(to, away)) return 'changed'
    away = { ...to, index }

    return to.way
  }

  return {
    /**
     * Whether this step still belongs to what is in front. After a pause only an unchanged window
     * says so. `unreadable`: there is no window to tell. `recipient`: the window does not say it is
     * who the message is for.
     */
    async check(
      index: number,
      paused: boolean,
      retrying = false,
      dropped = false,
    ): Promise<'here' | 'changed' | 'unreadable' | 'recipient' | 'up' | 'down'> {
      const step = steps[index]!

      form = null
      if (offScreen(step)) return 'here'
      if (opens(step)) {
        place = null

        return 'here'
      }
      // A reading that a pause cut is made now, before anything is judged by it.
      if (paused && unread) {
        if (!(await unread())) return 'unreadable'
        unread = null
      }
      if (lost(index)) return 'changed'
      if (paused && !place?.content) {
        if (!dropped || feeds(index)) return 'changed'
        const sight = await read((seen) => goesOnIn(seen, step, steps[index - 1], place))

        if (!sight) return 'unreadable'
        if (!goesOnIn(sight, step, steps[index - 1], place)) return 'changed'
        place = { window: sight.window, content: null, tab: place?.tab, exact: place?.exact }

        return 'here'
      }
      let front = here()
      const recipient = recipientOf(steps, index, drafts)
      const opening = step.ends !== 'delete' && opens(steps[index - 1] ?? step)

      if (
        paused &&
        place?.content &&
        place.draft &&
        front &&
        front.appPid !== place.window.appPid &&
        step.ends === 'send' &&
        step.step?.action === 'click' &&
        recipient?.name &&
        !recipient.form &&
        returnTo
      ) {
        if (!(await returnTo(place.window))) return 'changed'
        front = here()
        if (!front || !sameSurface(front, place.window)) return 'changed'
      }
      if (
        front &&
        place &&
        !paused &&
        step.direct?.action === 'keys' &&
        step.direct.keys === 'cmd+s' &&
        sameWindow(front, place.window) &&
        showsSaved(front.windowTitle ?? '', place.window.windowTitle ?? '')
      )
        place.window = front
      if (front && place && !sameSurface(front, place.window)) {
        const how = { form: !!recipient?.form, feeds: feeds(index) }
        const own = !paused && unsettled && followed(steps[index - 1], front, place.window, how)

        if (
          !own &&
          (paused ||
            !unsettled ||
            (!opening && !recipient?.name) ||
            !sameWindow(front, place.window))
        )
          return 'changed'
        if (own || (opening && !place.content)) place.window = front
      }
      place ??= atWindow(front)
      const writing =
        place && edge(place.window) && step.step?.action === 'type_text' && isBody(step)

      if (!paused && !feeds(index) && !writing) {
        // The page may have to go further than one scroll takes it.
        const again = retrying || away?.index === index ? await look() : null

        if (retrying && place?.tab && otherTab(place.tab, again?.tab)) return 'changed'

        // Refused, it may be out of view on its page.
        return (
          (front && again && sameSurface(front, again.window) && towards(index, again)) || 'here'
        )
      }
      // A page still loading is not another place.
      if (!place?.content && step.selector) await appears(step)
      // A tab pressed after the text may have put another conversation under the button.
      const isForm = (sight: Sight) => sight.page && !strayed(shown, sight, steps, index)
      const isOpen = (sight: Sight, asked = recipientOf(steps, index, drafts, sight)) =>
        !asked ||
        (asked.form && isForm(sight) && (!asked.pair || asked.pair === sight.pair)) ||
        (asked.name !== null && sight.names.includes(asked.name))
      let sight = await read((seen) => !recipient?.name || !!place?.content || isOpen(seen))

      if (
        sight?.pageContent &&
        !place?.content &&
        !paused &&
        recipient?.form &&
        steps[index - 1]?.direct?.action === 'open_url' &&
        step.step?.action === 'type_text'
      ) {
        const settled = await settledPage(sight, read)

        if (typeof settled === 'string') return settled
        sight = settled
        firstForm = step.ends ? null : safariForm(sight)
      }

      if (!sight) return 'unreadable'
      if (afterTyping(index)?.chooseDesktop && !sight.saveSheet) return 'changed'
      if (recipient?.form && sight.page) {
        const wanted = openedOrigin(steps, index)

        if (!sight.window.site || (wanted && sight.window.site !== wanted)) return 'changed'
      }
      // Right after an app or a page opens there may be no window yet when this step starts.
      place ??= { window: sight.window, content: null }
      // The title may only come once the page or the conversation asked for is open.
      if (
        !place.content &&
        unsettled &&
        sameWindow(sight.window, place.window) &&
        (opening || (recipient?.name && isOpen(sight)))
      )
        place.window = sight.window
      if (!sameSurface(sight.window, place.window)) return 'changed'
      if (!place.window.site) place.window = { ...place.window, site: sight.window.site }
      // While it was paused the person may have opened another record in the same tab.
      if (otherTab(place.tab, sight.tab, paused || place.exact)) return 'changed'
      if (
        place.content &&
        sight.content !== place.content &&
        (paused ||
          !(
            onlyLoaded(step, sight, place) ||
            onlyText(step, sight, place, pending.get(app(sight.window))?.body)
          ))
      ) {
        sight = paused ? null : await refreshedForm(retrying && firstForm, sight, look, step, place)
        if (!sight) return 'changed'
      }
      if (
        !isOpen(sight) &&
        !(isForm(sight) && (await filled(shown, sight, steps, index, drafts)))
      ) {
        form = await oneField(shown, sight, steps, index, drafts)
        if (!form) return 'recipient'
      }
      const earlier = pending.get(app(sight.window))
      // Text left in another page of the browser does not go with a payment, whose question says it.
      const pays =
        sight.page &&
        step.ends === 'send' &&
        step.step?.action === 'click' &&
        paysNow(step.selector?.redactedLabel ?? '', false)

      if (
        goesOut(step) &&
        step.ends !== 'delete' &&
        earlier &&
        !pays &&
        (!step.ends || (!recipient && !step.recipient))
      )
        return 'recipient'
      if (step.ends === 'send' && earlier && !sight.page) {
        if (!earlier.draft || !sameSurface(earlier.window, sight.window)) return 'changed'
        if (earlier.content && earlier.content !== sight.content) return 'changed'
        place.draft = earlier.draft
      }
      // The text of a message an earlier call wrote on a page: the question shows what it holds now.
      if (
        step.ends === 'send' &&
        step.step?.action === 'click' &&
        sight.page &&
        !edge(sight.window) &&
        !pays &&
        !recipient?.form &&
        (hasBody(drafts) || earlier?.body !== undefined) &&
        !(steps[index - 1]?.step?.action === 'type_text' && isBody(steps[index - 1]!))
      ) {
        const same =
          earlier?.body &&
          sameWindow(earlier.window, sight.window) &&
          earlier.window.site === sight.window.site &&
          !otherTab(earlier.tab, sight.tab)

        const draft = same && sight.draft?.(earlier.body!)

        if (!draft) return 'changed'
        place.draft = { ...draft, text: earlier.mark ?? draft.text }
        place.besideText = sight.besideText?.(earlier.body!)
      }
      if (isDraft(step) && !sight.page) place.draft = sight.draft?.(step) ?? null
      if (writing) place.draft = sight.tab ? (sight.draft?.(step, true) ?? null) : null
      if (step.ends === 'send' && edge(sight.window) && !pays && step.mark?.what !== 'form')
        place.draft =
          earlier &&
          sameSurface(earlier.window, sight.window) &&
          !!earlier.tab &&
          earlier.tab === sight.tab
            ? earlier.draft
            : null
      const whole = await wholeFor(sight, step, read, readWhole, !shown?.wrote)

      if (typeof whole === 'string') return whole
      if (whole !== sight) firstForm &&= safariForm(whole)
      sight = whole
      sending =
        step.ends === 'send' && recipient?.name && !recipient.form
          ? { name: recipient.name, before: sight.sentItems }
          : null
      checked = sight
      place.content = sight.content
      place.beside = sight.beside
      place.tab = sight.tab ?? place.tab
      around ??= sight.around

      return towards(index, sight) ?? 'here'
    },
    checked: () => checked,
    form: () => form,
    /** How far from view the control of the step is, when the page has to be scrolled for it. */
    gap: () => away?.gap ?? 0,
    /** The only place where this step may land. */
    of(index: number, bind = false): Shown | null {
      if (bind) {
        place ??= atWindow(here())
        if (place?.content && !place.draft) {
          return {
            ...place,
            draft: draftForShortcut(place, pending.get(app(place.window)), turnId),
          }
        }
      }

      return place && (feeds(index) ? place : { ...place, content: null, exact: false })
    },
    /** The person wrote something else there, and is asked about that. */
    rewritten(text: string) {
      if (!place?.draft) return
      place.draft = { ...place.draft, text }
      const earlier = pending.get(app(place.window))

      if (earlier?.draft) pending.set(app(place.window), { ...earlier, draft: place.draft })
      else if (earlier?.body) pending.set(app(place.window), { ...earlier, mark: text })
    },
    written(step: WorkStep, confirmed: boolean, tab?: string) {
      // Something was done on the page: from here on it may change its own address.
      if (place) Object.assign(place, { exact: false, tab: place.tab ?? tab })
      if (place && (isDraft(step) || (!confirmed && editsDraft(step))))
        pending.set(app(place.window), {
          ...place,
          content: null,
          draft: confirmed ? place.draft : null,
          ...bodyAfter(step, confirmed, pending.get(app(place.window))),
          turnId,
        })
    },
    async sentItem(expected: string) {
      if (!sending || !place || !expected) return false
      const sent = await appearedInSentItems(expected, place.window, sending, look, wait)

      if (sent) pending.delete(app(place.window))

      return sent
    },
    /**
     * Whether a send, or its text, was refused because its place is gone. An empty reading is no
     * proof. A field can be refused with the cursor already put in it, and a browser then draws its
     * own button there: as after typing, what is around the fields tells whether it is the same place.
     */
    async gone(index: number) {
      const sight = feeds(index) ? await look() : null

      if (!sight || sight.content === place?.content) return false
      if (
        !place ||
        moves(steps[index]!) ||
        (firstForm && safariForm(sight) !== firstForm) ||
        sight.around !== around ||
        !sameSurface(sight.window, place.window)
      )
        return true
      place.content = sight.content

      return false
    },
    /**
     * Whether a click was refused on a long page whose short reading does not get to its control. The
     * Bot is told of all of the page, so from here on it is read whole for this click.
     */
    async pastShort(index: number) {
      const { selector, step } = steps[index]!

      if (!readWhole || !selector || step?.action !== 'click' || feeds(index)) return false
      const sight = await look()

      if (!sight?.longer || !sight.page || !place || !sameSurface(sight.window, place.window))
        return false
      if (otherTab(place.tab, sight.tab)) return false
      if (sight.named?.(selector.role).includes(selector.redactedLabel)) return false
      readWhole(sight.window)
      further = true

      return true
    },
    /** This step is over: where the next one belongs. */
    async settle(index: number, confirmed = true) {
      const step = steps[index]!

      if (further) readWhole?.(null)
      further = false
      if (offScreen(step)) return
      firstForm = null
      unread = null

      if (step.ends === 'send' && confirmed && place) {
        const gone = pending.get(app(place.window))

        // What is written there from here on is another message.
        if (gone) pending.set(app(place.window), { ...gone, body: undefined, mark: undefined })
      }
      unsettled = moves(step) && !editsDraft(step)
      if (opens(step)) place = atWindow(here())
      else if (place) {
        place.content = null
        place.form = null
        place.exact = false
        const linked = feeds(index)
        const at = place
        const keep = readingAfter(at, step, {
          read: linked ? () => read() : look,
          around: linked ? around : undefined,
          drafted: () => {
            pending.set(app(at.window), { ...pending.get(app(at.window)), ...at, turnId })
          },
        })

        // Only what is held to the fields' surroundings can safely be read later.
        if (!unsettled && confirmed && (linked || isDraft(step)) && !(await keep()) && linked)
          unread = keep
      }
      if (unsettled) {
        around = null
        if (step.direct?.action !== 'window_scroll') delete place?.tab
        if (place) delete place.draft
      }
    },
  }
}
