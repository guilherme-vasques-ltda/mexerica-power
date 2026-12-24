// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The three seconds before something is sent or deleted for good. Nobody has to answer: it goes on
// by itself unless the person cancels. Pausing holds it back and Continue counts again.
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { SkybergaSessionController } from './session-controller.ts'
import type { WorkKind } from './work-step.ts'
import type { Go, SkybergaWork } from './work.ts'

export const HOLD_MS = 3000

export type EndingKind = 'send' | 'delete'
/** `to` is null when there are several places, or none is known. */
export type HoldFor = { kind: EndingKind; count: number; what: WorkKind; to: string | null }
export type Hold = HoldFor & { endsAt: number }
type Sessions = Pick<SkybergaSessionController, 'subscribe'>

export function createHold(
  sessions: Sessions,
  work: Pick<SkybergaWork, 'checkpoint'>,
  holdMs = HOLD_MS,
  showMs = 5000,
) {
  const listeners = new Set<(hold: Hold | null) => void>()
  let shown: Hold | null = null
  let cancelShown: (() => void) | null = null
  let startShown: (() => void) | null = null
  let last: Promise<unknown> = Promise.resolve()

  const show = (hold: Hold | null) => {
    shown = hold
    for (const listener of listeners) listener(hold)
  }

  function countdown(what: HoldFor, signal: AbortSignal) {
    return new Promise<'elapsed' | 'cancelled' | 'interrupted'>((resolve) => {
      const end = (how: 'elapsed' | 'cancelled' | 'interrupted') => {
        clearTimeout(timer)
        startShown = null
        off()
        signal.removeEventListener('abort', interrupt)
        cancelShown = null
        show(null)
        resolve(how)
      }
      const interrupt = () => end('interrupted')
      let timer: ReturnType<typeof setTimeout> | undefined
      const start = () => {
        startShown = null
        timer = setTimeout(() => end('elapsed'), holdMs)
      }
      const off = sessions.subscribe((snapshot) => {
        if (snapshot.state === 'stopped') interrupt()
        // Esc is a pause everywhere else. Here the person is saying no to what is about to go.
        else if (snapshot.state === 'paused_human')
          end(snapshot.pauseReason === 'escape' ? 'cancelled' : 'interrupted')
      })

      signal.addEventListener('abort', interrupt, { once: true })
      cancelShown = () => end('cancelled')
      if (signal.aborted || listeners.size === 0) return end('cancelled')
      timer = setTimeout(() => end('cancelled'), showMs)
      startShown = () => {
        clearTimeout(timer)
        start()
        show({ ...what, endsAt: Date.now() + holdMs })
      }
      show({ ...what, endsAt: Date.now() + holdMs })
    })
  }

  async function count(
    grant: SkybergaGrant,
    what: HoldFor,
    signal: AbortSignal,
  ): Promise<Go | 'cancelled' | 'interrupted' | null> {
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
        if (!listeners.size) cancelShown?.()
      }
    },
    /** The bar has it on the screen: the three seconds start now. */
    shown(endsAt: number) {
      if (shown?.endsAt === endsAt) startShown?.()
    },
    cancel() {
      cancelShown?.()
    },
  }
}

export type SkybergaHold = ReturnType<typeof createHold>
