// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The password in the middle of a saved request. The person types it and chooses Continue: nothing
// of it is read, kept or sent. While it is being typed the field blocks every step, and no lock is
// loosened for this: something else comes to the front, the field lets go by itself, and the one
// button after it is pressed in the window behind.
import { isDeepStrictEqual } from 'node:util'

import { bareName } from '../approve-step.ts'
import { pauseFor, watchFor } from '../step-evidence.ts'
import { hasTabs, otherTab } from '../step-tab.ts'

import type { SavedStep } from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import type { Landing } from '../work-step.ts'
import type { Sight, StepWindow } from '../window-view.ts'

const LOOK_MS = 500
/** How long the page may take to go on after the button. */
const LEFT = { watchMs: 10_000, pollMs: 250 }

export type YoursDeps = {
  /** The window in front, or null while nothing may be read, as with the cursor in the field. */
  look: (signal: AbortSignal) => Promise<Sight | null>
  /** The window in front by its name, site and tab alone, also while nothing may be read. */
  where: () => Promise<{ window: StepWindow; tab?: string } | null>
  /** A password field has the cursor. */
  secure: () => boolean
  paused: () => boolean
  /** The session is paused by a password field and by nothing else. */
  locked: () => boolean
  /** Goes on after a pause. False while something still holds it. */
  resume: () => Promise<boolean>
  /** That window behind, with no lock, ready for one press. False when it did not work. */
  behind: (window: StepWindow, turnId: string, tab?: string) => Promise<boolean>
  /** That window in front again, and the session as it was. Always called after `behind`. */
  back: () => Promise<void>
}
/** `gone`: the field is no longer there, because the person went on by themselves. */
export type Passed =
  | { how: 'front' | 'behind'; landing: Landing }
  | { how: 'gone'; entered: boolean }
  | { how: 'elsewhere' }

/** What can be pressed in a window that is behind. */
const pressed = (step: SavedStep | undefined) =>
  step?.action === 'click' && step.role === 'AXButton'

type Place = Pick<Sight, 'window' | 'secure' | 'tab'>
const landingOf = ({ window }: Place): Landing => ({
  appPid: window.appPid,
  windowId: window.windowId,
  site: window.site ?? undefined,
})

const sameLanding = (a: Place, b: Place) => isDeepStrictEqual(landingOf(a), landingOf(b))

export function createYours(deps: YoursDeps) {
  let go: (() => void) | null = null

  const asked = (signal: AbortSignal) =>
    new Promise<boolean>((resolve) => {
      const end = (how: boolean) => {
        go = null
        signal.removeEventListener('abort', cut)
        resolve(how)
      }
      const cut = () => end(false)

      go = () => end(true)
      signal.addEventListener('abort', cut, { once: true })
      if (signal.aborted) cut()
    })

  return {
    /** The person chose Continue. False when nothing waits for it. */
    carryOn() {
      const waiting = go

      waiting?.()

      return waiting !== null
    },
    /** Waits for the person. `stuck`: the cursor has to leave the field first. Null when it was cut. */
    async pass(
      next: SavedStep | undefined,
      turnId: string,
      signal: AbortSignal,
      stuck: () => void,
    ): Promise<Passed | null> {
      const over = new AbortController()
      const watching = AbortSignal.any([signal, over.signal])
      let seen: Place | null = null

      // The place is the one with the field, and the first one until there is such a field. While
      // the field holds the session nothing is read: only which window, site and tab are in front.
      const watch = async () => {
        while (!watching.aborted) {
          const closed = deps.secure() || deps.paused()
          const front = closed ? await deps.where() : null
          const now: Place | null = closed
            ? front && { ...front, secure: deps.secure() }
            : seen?.secure
              ? null
              : await deps.look(watching).catch(() => null)
          const same = !seen || now?.window.windowId === seen.window.windowId

          if (now && !watching.aborted && (now.secure || !seen?.secure))
            if (closed ? same : !seen || now.secure) seen = now
          await pauseFor(LOOK_MS, watching)
        }
      }

      void watch()
      try {
        while (await asked(signal)) {
          const front = await deps.where()
          const place = seen as Place | null
          // The page where the password was typed is no longer the one in front.
          const moved =
            !!place?.secure && (place.tab ? otherTab(place.tab, front?.tab) : hasTabs(place.window))

          if (!deps.secure() && (!deps.paused() || (await deps.resume()))) {
            const now = await deps.look(signal).catch(() => null)

            if (now && place?.secure && !now.secure)
              return { how: 'gone', entered: !shows(now, next) }
            if (now && place && (moved || !sameLanding(now, place))) return { how: 'elsewhere' }
            if (now)
              return {
                how: 'front',
                landing: {
                  ...landingOf(now),
                  at: { window: now.window, tab: place?.tab ?? now.tab },
                },
              }
          } else if (place && pressed(next)) {
            if (moved) return { how: 'elsewhere' }
            // Its title as it is now: the page may have been seen first while it was loading.
            const { window } = front && sameLanding(place, front) ? front : place

            if (await deps.behind(place.window, turnId, place.tab).catch(() => false))
              return {
                how: 'behind',
                landing: { ...landingOf(place), at: { window, tab: place.tab } },
              }
            await deps.back()
          }
          if (signal.aborted) return null
          stuck()
        }

        return null
      } finally {
        over.abort()
      }
    },
    back: deps.back,
    locked: deps.locked,
    /** Whether the page went on, in the same window. The button is never pressed a second time. */
    async left({ appPid, windowId }: Landing, signal: AbortSignal): Promise<boolean> {
      const gone = await watchFor(
        async () => {
          if (deps.secure() || deps.paused()) return null
          const sight = await deps.look(signal).catch(() => null)

          const same = sight?.window.appPid === appPid && sight.window.windowId === windowId

          return same && !sight.secure ? true : null
        },
        signal,
        LEFT,
      )

      return gone === true
    },
  }
}

/** Whether the button that comes next is here. What is no button is looked for as always. */
const shows = (sight: Sight, next: SavedStep | undefined) =>
  next?.action !== 'click' ||
  (sight.named?.(next.role) ?? []).some((name) => bareName(name) === bareName(next.label))

export type SkybergaYours = ReturnType<typeof createYours>
