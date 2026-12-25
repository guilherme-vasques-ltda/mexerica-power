// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Carries the pause and the end of a Skyberga session to the person's Chrome. Only the server talks to
// the extension there, so the server is asked to cut what the person asked for in the conversation of
// this session, and to hold the rest until they continue. Other work of their Bots goes on.
import type { call } from '../../../atlas/client.ts'
import type { SkybergaSessionController } from './session-controller.ts'

/** The server lets go of a hold it has not heard about for 60 s. */
const RENEW_MS = 20_000
/** The server answers within 3 s; this leaves room for the way there and back. */
const ANSWER_MS = 5000
const END_TRIES = 3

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

  // Once the session is over nobody says which conversation it was in.
  controller.subscribe(() => {
    const grant = controller.grant()

    if (grant) session = { conversationId: grant.conversationId, pauseId: grant.sessionId }
  })

  const put = (of: Session, state: 'paused' | 'running' | 'ended') =>
    request<{ stopped?: boolean }>(
      'PUT',
      '/mexerica-chrome/hold',
      { ...of, state },
      { retry: false, timeoutMs: ANSWER_MS },
    )

  function ask(of: Session, state: 'paused' | 'running') {
    const answer = last.then(() => (of.pauseId === session?.pauseId ? put(of, state) : null))

    last = answer.catch(() => {})

    return answer
  }

  async function tell(of: Session) {
    for (let left = END_TRIES; left > 0; left--) {
      try {
        return await put(of, 'ended')
      } catch (error) {
        if (left === 1) console.warn('[skyberga] the end did not reach Chrome', error)
        else await new Promise((resolve) => setTimeout(resolve, renewMs / 10))
      }
    }
  }

  return {
    /** Rejects when it is not known that Chrome stopped. */
    async stop(): Promise<void> {
      const of = session

      if (!of) throw new Error('No session to pause')
      clearInterval(renewal)
      renewal = setInterval(() => void ask(of, 'paused').catch(() => {}), renewMs)
      const answer = await ask(of, 'paused')

      if (!answer?.stopped) throw new Error('Chrome did not confirm that it stopped')
    },
    go() {
      clearInterval(renewal)
      // Unheard, what was paused stays stopped until the person asks for it again.
      if (session) ask(session, 'running').catch(() => {})
    },
    /** At once, without waiting for a pause going on: the server ignores one that lands after it. */
    end() {
      clearInterval(renewal)
      if (session) ending = tell(session)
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
