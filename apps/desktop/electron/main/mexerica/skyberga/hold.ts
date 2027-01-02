// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The short question before something is sent, deleted or paid. Nothing happens without a yes to
// this very question, given while it was in view. No answer is a no.
import { randomUUID } from 'node:crypto'
import { answerOf } from './answer-words.ts'
import type { BarEnding } from '../../../../../../packages/skyberga/src/bar.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { SkybergaSessionController } from './session-controller.ts'
import type { Go, SkybergaWork } from './work.ts'

export const ANSWER_MS = 60_000

/** What a step does that cannot be taken back. */
export type EndingKind = 'send' | 'delete' | 'approve'
/** `to` is the name of the thing or of who gets it. Null when none is known. */
export type HoldFor = Pick<BarEnding, 'kind' | 'what' | 'to' | 'message'>
export type Hold = BarEnding
/** How a yes in words that did not count is told: what else the person may do. */
type Unconfirmed = 'yes_unconfirmed' | 'yes_needs_click'
type Outcome = 'yes' | 'cancelled' | 'interrupted' | 'notice_unavailable'
type Sessions = Pick<SkybergaSessionController, 'subscribe'>

export function createHold(
  sessions: Sessions,
  work: Pick<SkybergaWork, 'checkpoint'>,
  answerMs = ANSWER_MS,
  showMs = 5000,
) {
  const listeners = new Set<(hold: Hold | null) => void>()
  const unconfirmed = new Set<(code: Unconfirmed) => void>()
  let shown: Hold | null = null
  let seen = false
  let settle: ((how: Outcome) => void) | null = null
  let painted: (() => void) | null = null
  let change: Hold['kind'] | null = null
  let last: Promise<unknown> = Promise.resolve()

  const show = (hold: Hold | null) => {
    shown = hold
    for (const listener of listeners) listener(hold)
  }

  function question(what: HoldFor, signal: AbortSignal) {
    return new Promise<Outcome>((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined
      const end = (how: Outcome) => {
        if (settle !== end) return
        clearTimeout(timer)
        off()
        signal.removeEventListener('abort', interrupt)
        settle = null
        painted = null
        seen = false
        show(null)
        resolve(how)
      }
      const interrupt = () => end('interrupted')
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

      settle = end
      if (signal.aborted) return interrupt()
      if (listeners.size === 0) return end('notice_unavailable')
      signal.addEventListener('abort', interrupt, { once: true })
      timer = setTimeout(() => end('notice_unavailable'), showMs)
      painted = () => {
        if (seen) return
        seen = true
        clearTimeout(timer)
        timer = setTimeout(() => end('cancelled'), answerMs)
      }
      show({ ...what, id: randomUUID(), check: randomUUID() })
    })
  }

  async function ask(
    grant: SkybergaGrant,
    what: HoldFor,
    signal: AbortSignal,
  ): Promise<Go | Exclude<Outcome, 'yes'> | null> {
    const go = await work.checkpoint(grant, signal)

    if (!go) return null
    // After a pause, whoever asked looks at the place again before anything is shown.
    if (go.lookAgain) return 'interrupted'
    const how = await question(what, signal)

    return how === 'yes' ? go : how
  }

  /**
   * What the person wrote while it was asked. Any words but a plain yes end it as a no.
   * `change`: they say something else, which is the next request.
   */
  function answer(text: string): 'answered' | 'change' | null {
    change = null
    if (!shown) return null
    const { kind } = shown
    const said = answerOf(text, kind)

    // A yes to what was not in view yet is a yes to nothing.
    if (said === 'yes' && !seen) return 'answered'
    // Words may come from anywhere: access to an app takes the person's own click.
    if (said === 'yes' && kind === 'app_access') {
      for (const listener of unconfirmed) listener('yes_needs_click')

      return 'answered'
    }
    if (!said) change = kind
    settle?.(said === 'yes' ? 'yes' : 'cancelled')

    return said ? 'answered' : 'change'
  }

  return {
    /**
     * One at a time on this computer. Null when the session or `signal` ended, and `interrupted`
     * when a pause cut it: it is asked again once the place was seen to be the same.
     */
    wait(grant: SkybergaGrant, what: HoldFor, signal: AbortSignal) {
      const next = last.then(() => ask(grant, what, signal))

      last = next.catch(() => null)

      return next
    },
    current: () => shown,
    subscribe(listener: (hold: Hold | null) => void) {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
        if (!listeners.size) settle?.('notice_unavailable')
      }
    },
    /** The bar painted it, uncovered: from here on a yes counts. */
    shown(id: string, check: string) {
      if (shown?.id === id && shown.check === check) painted?.()
    },
    unavailable(id: string) {
      if (shown?.id === id) settle?.('notice_unavailable')
    },
    accept(id: string) {
      if (shown?.id === id && seen) settle?.('yes')
    },
    cancel(id: string) {
      if (shown?.id === id) settle?.('cancelled')
    },
    answer,
    /** The question in view now, for a press of the microphone button to be about it. */
    inView: () => (shown && seen ? shown.id : null),
    /**
     * The same, said out loud. `pressed`: the question in view when the person pressed the
     * microphone button, once they let go, and null for any other open microphone. A yes counts for
     * that question alone. Any other leaves the question open, and the bar says how to confirm.
     */
    hear(text: string, pressed: string | null): 'answered' | 'change' | null {
      if (shown && answerOf(text, shown.kind) === 'yes' && (!seen || shown.id !== pressed)) {
        const code = shown.kind === 'app_access' ? 'yes_needs_click' : 'yes_unconfirmed'

        for (const listener of unconfirmed) listener(code)

        return 'answered'
      }

      return answer(text)
    },
    onUnconfirmed(listener: (code: Unconfirmed) => void) {
      unconfirmed.add(listener)

      return () => {
        unconfirmed.delete(listener)
      }
    },
    /** Whether these words are a plain yes or no to what is asked now. */
    answers: (text: string) => shown !== null && answerOf(text, shown.kind) !== null,
    /** What the person was asked when they said something else instead. Told once. */
    takeChange() {
      const was = change

      change = null

      return was
    },
  }
}

export type SkybergaHold = ReturnType<typeof createHold>
