// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 330] -- Where a step belongs is one decision, read in one place. */
// Where work in several steps belongs. The person may open another app or another conversation at
// any moment, and buttons there have the same names: a step only lands where the ones before it were.
import { appearedInSentItems, draftForShortcut } from './step-draft.ts'
import { isDraft, recipientOf } from './recipient.ts'
import { sameSurface } from './safety-gate.ts'
import { showsSaved } from './step-evidence.ts'
import {
  goesOnIn,
  openedOrigin,
  reader,
  refreshedForm,
  safariForm,
  settledPage,
} from './step-retry.ts'
import { filled, otherTab, stillInTab } from './step-tab.ts'
import { atWindow, sameWindow } from './window-view.ts'
import { editsDraft, goesOut, needsPlace, opens } from './work-step.ts'

import type { Sight, StepWindow } from './window-view.ts'
import type { Drafts } from './recipient.ts'
import type { WorkStep } from './work-step.ts'
import type { DraftCheck, PendingDraft, Sending } from './step-draft.ts'

/** The window the steps are in. `content` is what it has to show still, when that matters. */
export type Place = { window: StepWindow; content: string | null; draft?: DraftCheck | null }
export type Shown = Place & { form?: string | null; tab?: string; exact?: boolean }

type Deps = {
  steps: readonly WorkStep[]
  turnId: string
  /** The window the Bot was last shown, when these steps come from it. */
  shown: Shown | null
  /** Text left by earlier calls, and not sent since. */
  drafts: Drafts
  pending: Map<string, PendingDraft>
  here: () => StepWindow | null
  returnTo?: (window: StepWindow) => Promise<boolean>
  look: () => Promise<Sight | null>
  appears: (step: WorkStep) => Promise<boolean>
  /** False once there is no point in waiting. */
  wait: () => Promise<boolean>
}

/** Anything but typing may bring up another window of the same app, or change what this one shows. */
const moves = ({ step }: WorkStep) => step?.action !== 'type_text'

export function createStepPlace({
  steps,
  turnId,
  shown,
  drafts,
  pending,
  here,
  returnTo,
  look,
  appears,
  wait,
}: Deps) {
  let place: Shown | null = shown && { ...shown, exact: !!shown.tab && shown.exact !== false }
  /** Nothing says yet what this window shows, or the last step may still be changing it. */
  let unsettled = place === null
  /** What typing leaves as it is, since the first text of a send still to come. */
  let around: string | null = null
  let firstForm: string | null = null
  let sending: Sending | null = null
  const app = (window: StepWindow) => window.bundleId || String(window.appPid)
  const afterTyping = (index: number) => steps.slice(index).find(moves)

  /** Whether this step sends, or types what is about to be sent. */
  const feeds = (index: number) => needsPlace(afterTyping(index))

  /**
   * Whether this window is what the step before brought up: a page that went on to the next one, or
   * another window of the same app. What goes out only follows inside the same page's site.
   */
  function followed(index: number, front: StepWindow, from: StepWindow, form: boolean) {
    const before = steps[index - 1]

    if (!before || !moves(before) || front.appPid !== from.appPid) return false
    if (!feeds(index)) return true

    return form && sameWindow(front, from) && !!from.site && front.site === from.site
  }

  const read = reader(look, wait)

  return {
    /** Typing left this step with no known place: what is open now may be somewhere else. */
    lost: (index: number) => !opens(steps[index]!) && !unsettled && feeds(index) && !place?.content,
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

      if (opens(step)) {
        place = null

        return 'here'
      }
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
        const own = !paused && unsettled && followed(index, front, place.window, !!recipient?.form)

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
      if (!paused && !feeds(index)) return retrying ? stillInTab(place, look) : 'here'
      // A page still loading is not another place.
      if (!place?.content && step.selector) await appears(step)
      const isOpen = (sight: Sight) =>
        !recipient ||
        (recipient.form && sight.page && (!recipient.pair || recipient.pair === sight.pair)) ||
        (recipient.name !== null && sight.names.includes(recipient.name))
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
      if (otherTab(place.tab, sight.tab, place.exact)) return 'changed'
      if (place.content && sight.content !== place.content) {
        sight = paused ? null : await refreshedForm(retrying && firstForm, sight, look, step, place)
        if (!sight) return 'changed'
      }
      if (!isOpen(sight) && !(await filled(shown, sight, steps, index, drafts))) return 'recipient'
      const earlier = pending.get(app(sight.window))

      if (
        goesOut(step) &&
        step.ends !== 'delete' &&
        earlier &&
        (!step.ends || (!recipient && !step.recipient))
      )
        return 'recipient'
      if (step.ends === 'send' && earlier && !sight.page) {
        if (!earlier.draft || !sameSurface(earlier.window, sight.window)) return 'changed'
        if (earlier.content && earlier.content !== sight.content) return 'changed'
        place.draft = earlier.draft
      }
      if (isDraft(step) && !sight.page) place.draft = sight.draft?.(step) ?? null
      sending =
        step.ends === 'send' && recipient?.name && !recipient.form
          ? { name: recipient.name, before: sight.sentItems }
          : null
      place.content = sight.content
      place.tab = sight.tab ?? place.tab
      around ??= sight.around

      return sight.scrollTo?.(step) ?? 'here'
    },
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
    written(step: WorkStep, confirmed: boolean, tab?: string) {
      // Something was done on the page: from here on it may change its own address.
      if (place) Object.assign(place, { exact: false, tab: place.tab ?? tab })
      if (place && (isDraft(step) || (!confirmed && editsDraft(step))))
        pending.set(app(place.window), {
          ...place,
          content: null,
          draft: confirmed ? place.draft : null,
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
    /** This step is over: where the next one belongs. */
    async settle(index: number, confirmed = true) {
      firstForm = null
      const step = steps[index]!

      unsettled = moves(step) && !editsDraft(step)
      if (opens(step)) place = atWindow(here())
      else if (place) {
        place.content = null
        place.form = null
        place.exact = false
        const linked = feeds(index)

        if (!unsettled && confirmed && (linked || isDraft(step))) {
          const sight = linked ? await read() : await look()

          // Moved while it was being written: nothing after it belongs to what is open now.
          if (
            sight &&
            sameSurface(sight.window, place.window) &&
            !otherTab(place.tab, sight.tab) &&
            (!linked || sight.around === around)
          ) {
            place.content = sight.content
            if (isDraft(step) && !sight.page) {
              place.window = sight.window
              place.draft = sight.draft?.(step) ?? null
              pending.set(app(place.window), { ...place, turnId })
            }
          }
        }
      }
      if (unsettled) {
        around = null
        if (step.direct?.action !== 'window_scroll') delete place?.tab
        if (place) delete place.draft
      }
    },
  }
}
