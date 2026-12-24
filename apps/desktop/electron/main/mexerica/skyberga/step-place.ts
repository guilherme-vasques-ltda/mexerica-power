// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Where work in several steps belongs. The person may open another app or another conversation at
// any moment, and buttons there have the same names: a step only lands where the ones before it were.
import { recipientOf } from './recipient.ts'
import { sameSurface } from './safety-gate.ts'

import type { SurfaceIdentity } from './safety-gate.ts'
import type { Sight } from './window-view.ts'
import type { Drafts } from './recipient.ts'
import type { WorkStep } from './work-step.ts'

/** The window the steps are in. `content` is what it has to show still, when that matters. */
export type Place = { window: SurfaceIdentity; content: string | null }

type Deps = {
  steps: readonly WorkStep[]
  /** The window the Bot was last shown, when these steps come from it. */
  shown: Place | null
  /** Text left by earlier calls, and not sent since. */
  drafts: Drafts
  here: () => SurfaceIdentity | null
  look: () => Promise<Sight | null>
  appears: (step: WorkStep) => Promise<boolean>
  /** False once there is no point in waiting. */
  wait: () => Promise<boolean>
}

/** A conversation just asked for, or a window still being drawn, may take this long to be read. */
const OPENS_MS = 3000

export const opens = ({ direct }: WorkStep) =>
  direct?.action === 'open_app' || direct?.action === 'switch_app' || direct?.action === 'open_url'
/** Anything but typing may bring up another window of the same app, or change what this one shows. */
const moves = ({ step }: WorkStep) => step?.action !== 'type_text'
/** It goes out to whatever is open. */
const goesOut = ({ ends, direct }: WorkStep) =>
  ends !== null || (direct?.action === 'keys' && /(?:^|\+)(?:return|enter)$/i.test(direct.keys))

/** The same window, whatever its title says now. */
const sameWindow = (a: SurfaceIdentity, b: SurfaceIdentity) =>
  a.appPid === b.appPid && a.windowId === b.windowId

export function createStepPlace({ steps, shown, drafts, here, look, appears, wait }: Deps) {
  let place = shown && { ...shown }
  /** Nothing says yet what this window shows, or the last step may still be changing it. */
  let unsettled = place === null
  /** What typing leaves as it is, since the first text of a send still to come. */
  let around: string | null = null

  /** Whether this step sends, or types what is about to be sent. */
  const feeds = (index: number) => {
    const after = steps.slice(index).find(moves)

    return after !== undefined && goesOut(after)
  }

  /** Reads again while the window cannot be read, or does not show yet what it should. */
  async function read(ready: (sight: Sight) => boolean = () => true) {
    const until = performance.now() + OPENS_MS
    let sight = await look()

    while (!(sight && ready(sight)) && performance.now() < until && (await wait()))
      sight = await look()

    return sight
  }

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
    ): Promise<'here' | 'changed' | 'unreadable' | 'recipient'> {
      const step = steps[index]!

      if (opens(step)) {
        place = null

        return 'here'
      }
      if (paused && !place?.content) return 'changed'
      const front = here()

      // Typing in a document can mark its own title. A step that sends or types nothing may go on.
      if (front && place && moves(step) && !goesOut(step) && sameWindow(front, place.window))
        place.window = front
      if (front && place && !sameSurface(front, place.window)) {
        if (!unsettled || goesOut(step) || front.appPid !== place.window.appPid) return 'changed'
        place = null
      }
      if (front) place ??= { window: front, content: null }
      if (!paused && !feeds(index)) return 'here'
      // A page still loading is not another place.
      if (!place?.content && step.selector) await appears(step)
      const recipient = recipientOf(steps, index, drafts)
      const isOpen = (sight: Sight) =>
        !recipient ||
        (recipient.form && sight.page) ||
        (recipient.name !== null && sight.names.includes(recipient.name))
      const sight = await read((seen) => !recipient?.name || !!place?.content || isOpen(seen))

      if (!sight) return 'unreadable'
      // Right after an app or a page opens there may be no window yet when this step starts.
      place ??= { window: sight.window, content: null }
      // The title may only come once the page or the conversation asked for is open.
      if (!place.content && unsettled && sameWindow(sight.window, place.window))
        place.window = sight.window
      if (!sameSurface(sight.window, place.window)) return 'changed'
      if (place.content && sight.content !== place.content) return 'changed'
      if (!isOpen(sight)) return 'recipient'
      place.content = sight.content
      around ??= sight.around

      return 'here'
    },
    /** The only place where this step may land. */
    of: (index: number): Place | null =>
      place && (feeds(index) ? place : { ...place, content: null }),
    /** Whether a send, or its text, was refused because its place is gone. An empty reading is no proof. */
    async gone(index: number) {
      const sight = feeds(index) ? await look() : null

      return sight !== null && sight.content !== place?.content
    },
    /** This step is over: where the next one belongs. */
    async settle(index: number) {
      const step = steps[index]!

      unsettled = moves(step)
      if (opens(step)) {
        const window = here()

        place = window && { window, content: null }
      } else if (place) {
        place.content = null
        if (!unsettled && feeds(index)) {
          const sight = await read()

          // Moved while it was being written: nothing after it belongs to what is open now.
          if (sight && sameSurface(sight.window, place.window) && sight.around === around)
            place.content = sight.content
        }
      }
      if (unsettled) around = null
    },
  }
}
