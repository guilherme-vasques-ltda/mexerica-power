// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The three seconds before something is sent or deleted for good. Nobody has to answer: it goes on
// by itself unless the person cancels. Pausing holds it back and Continue counts again.
import { randomUUID } from 'node:crypto'
import type { BarEnding } from '../../../../../../packages/skyberga/src/bar.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { SkybergaSessionController } from './session-controller.ts'
import type { Go, SkybergaWork } from './work.ts'

export const HOLD_MS = 3000
const CHECK_MS = 200
const MAX_GAP_MS = 600

export type EndingKind = BarEnding['kind']
/** `to` is null when there are several places, or none is known. */
export type HoldFor = Pick<BarEnding, 'kind' | 'count' | 'what' | 'to'>
export type Hold = BarEnding
type Outcome = 'elapsed' | 'cancelled' | 'interrupted' | 'notice_unavailable'
type Sessions = Pick<SkybergaSessionController, 'subscribe'>

export function createHold(
  sessions: Sessions,
  work: Pick<SkybergaWork, 'checkpoint'>,
  holdMs = HOLD_MS,
  showMs = 5000,
) {
  const listeners = new Set<(hold: Hold | null) => void>()
  let shown: Hold | null = null
  let dismiss: ((how: Exclude<Outcome, 'elapsed'>) => void) | null = null
  let answer: (() => void) | null = null
  let last: Promise<unknown> = Promise.resolve()

  const show = (hold: Hold | null) => {
    shown = hold
    for (const listener of listeners) listener(hold)
  }

  function countdown(what: HoldFor, signal: AbortSignal) {
    return new Promise<Outcome>((resolve) => {
      const id = randomUUID()
      let timer: ReturnType<typeof setTimeout> | undefined
      let until: number | undefined
      let endsAt = Date.now() + holdMs
      let validUntil = performance.now() + showMs
      let validDate = Date.now() + showMs
      const expired = () => performance.now() >= validUntil || Date.now() >= validDate
      const end = (how: Outcome) => {
        if (!dismiss) return
        clearTimeout(timer)
        answer = null
        off()
        signal.removeEventListener('abort', interrupt)
        dismiss = null
        show(null)
        resolve(how)
      }
      const interrupt = () => end('interrupted')
      const unavailable = () => end('notice_unavailable')
      const ask = () => {
        if (expired()) return unavailable()
        const remaining = until === undefined ? holdMs : until - performance.now()
        const last = until !== undefined && remaining <= 0

        timer = setTimeout(unavailable, Math.max(0, validUntil - performance.now()))
        answer = () => {
          clearTimeout(timer)
          answer = null
          if (expired()) return unavailable()
          if (last) return end('elapsed')
          const now = performance.now()

          if (until === undefined) {
            until = now + holdMs
            endsAt = Date.now() + holdMs
          }
          validUntil = now + MAX_GAP_MS
          validDate = Date.now() + MAX_GAP_MS
          const left = Math.max(0, until - now)

          timer = setTimeout(ask, Math.ceil(Math.min(CHECK_MS, left % 1000 || left)))
        }
        show({
          ...what,
          id,
          check: randomUUID(),
          seconds: Math.max(1, Math.ceil(remaining / 1000)),
          endsAt,
        })
      }
      const off = sessions.subscribe((snapshot) => {
        if (
          snapshot.state === 'stopped' ||
          snapshot.state === 'pointing' ||
          snapshot.state === 'confirming_crop'
        )
          interrupt()
        // Esc is a pause everywhere else. Here the person is saying no to what is about to go.
        else if (snapshot.state === 'paused_human')
          end(snapshot.pauseReason === 'escape' ? 'cancelled' : 'interrupted')
      })

      dismiss = end
      if (signal.aborted) return interrupt()
      if (listeners.size === 0) return unavailable()
      signal.addEventListener('abort', interrupt, { once: true })
      ask()
    })
  }

  async function count(
    grant: SkybergaGrant,
    what: HoldFor,
    signal: AbortSignal,
  ): Promise<Go | Exclude<Outcome, 'elapsed'> | null> {
    const go = await work.checkpoint(grant, signal)

    if (!go) return null
    // After a pause, whoever asked looks at the place again before anything is shown.
    if (go.lookAgain) return 'interrupted'
    const how = await countdown(what, signal)

    return how === 'elapsed' ? go : how
  }

  return {
    /**
     * One at a time on this computer. Null when the session or `signal` ended, and `interrupted`
     * when a pause cut it: it is asked again once the place was seen to be the same.
     */
    wait(grant: SkybergaGrant, what: HoldFor, signal: AbortSignal) {
      const next = last.then(() => count(grant, what, signal))

      last = next.catch(() => null)

      return next
    },
    current: () => shown,
    subscribe(listener: (hold: Hold | null) => void) {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
        if (!listeners.size) dismiss?.('notice_unavailable')
      }
    },
    shown(id: string, check: string) {
      if (shown?.id === id && shown.check === check) answer?.()
    },
    unavailable(id: string) {
      if (shown?.id === id) dismiss?.('notice_unavailable')
    },
    cancel(id: string) {
      if (shown?.id === id) dismiss?.('cancelled')
    },
  }
}

export type SkybergaHold = ReturnType<typeof createHold>
