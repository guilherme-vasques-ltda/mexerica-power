// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Carries the pause and the end of a Skyberga session to the person's Chrome. Only the server talks to
// the extension there, so the server is asked to cut what the person asked for in the conversation of
// this session, and to hold the rest until they continue. Other work of their Bots goes on.
import type { call } from '../../../atlas/client.ts'
import type { SkybergaSessionController } from './session-controller.ts'

/** The server lets go of a hold it has not heard about for 60 s: three renewals. */
const RENEW_MS = 20_000
const LAPSED = 3
/** The server answers within 3 s; this leaves room for the way there and back. */
const ANSWER_MS = 5000
const TRIES = 3

type Session = { conversationId: string; pauseId: string }

export function createChromeHold(
  request: typeof call,
  controller: Pick<SkybergaSessionController, 'grant' | 'subscribe'>,
  renewMs = RENEW_MS,
) {
  let session: Session | null = null
  let renewal: ReturnType<typeof setInterval> | undefined
  /** One at a time and in order: a late renewal must not hold Chrome again after it was let go. */
  let last: Promise<unknown> = Promise.resolve()
  let ending: Promise<unknown> = Promise.resolve()
  /** Moves at each Pause, Continue and end: what an older one still had to say is dropped. */
  let turn = 0

  // Once the session is over nobody says which conversation it was in.
  controller.subscribe(() => {
    const grant = controller.grant()

    if (grant) session = { conversationId: grant.conversationId, pauseId: grant.sessionId }
  })

  // The number tells the server which is newer, when a request it was slow to get lands late.
  const put = (of: Session, state: 'paused' | 'running' | 'ended', mine: number) =>
    request<{ stopped?: boolean }>(
      'PUT',
      `/mexerica-chrome/hold?turn=${mine}`,
      { ...of, state },
      { retry: false, timeoutMs: ANSWER_MS },
    )

  function ask(of: Session, state: 'paused' | 'running', mine: number) {
    const answer = last.then(() => (mine === turn ? put(of, state, mine) : null))

    last = answer.catch(() => {})

    return answer
  }

  async function insist(what: string, send: () => Promise<unknown>) {
    for (let left = TRIES; left > 0; left--) {
      try {
        return await send()
      } catch (error) {
        if (left === 1) console.warn(`[skyberga] the ${what} did not reach Chrome`, error)
        else await new Promise((resolve) => setTimeout(resolve, renewMs / 10))
      }
    }
  }

  return {
    /**
     * Rejects when it is not known that Chrome stopped. `report` hears what each renewal found, and
     * that the hold may have lapsed, letting a new request of the person reach Chrome.
     */
    async stop(report: (stopped: boolean) => void = () => {}): Promise<void> {
      const of = session

      if (!of) throw new Error('No session to pause')
      const mine = ++turn

      clearInterval(renewal)
      let unheard = 0
      const renew = async () => {
        try {
          const answer = await ask(of, 'paused', mine)

          if (mine !== turn) return
          unheard = 0
          report(answer?.stopped === true)
        } catch {
          if (mine === turn && ++unheard === LAPSED) report(false)
        }
      }

      renewal = setInterval(() => void renew(), renewMs)
      const answer = await ask(of, 'paused', mine)

      if (!answer?.stopped) throw new Error('Chrome did not confirm that it stopped')
    },
    go() {
      const of = session
      const mine = ++turn

      clearInterval(renewal)
      // Unheard every time, what was paused stays stopped until the person asks for it again.
      if (of) void insist('Continue', () => ask(of, 'running', mine))
    },
    /** At once, without waiting for a pause going on: the server ignores one that lands after it. */
    end() {
      const of = session
      const mine = ++turn

      clearInterval(renewal)
      if (of) ending = insist('end', () => put(of, 'ended', mine))
      session = null
      // The next session does not wait for what this one still had on its way.
      last = Promise.resolve()
    },
    /** For the app closing: the end was heard, or there is no more time to wait for it. */
    async settled(): Promise<void> {
      let timer: ReturnType<typeof setTimeout> | undefined

      await Promise.race([
        ending,
        new Promise((resolve) => {
          timer = setTimeout(resolve, ANSWER_MS)
        }),
      ])
      clearTimeout(timer)
    },
  }
}
