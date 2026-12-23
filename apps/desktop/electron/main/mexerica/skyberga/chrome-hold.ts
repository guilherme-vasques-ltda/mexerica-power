// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Carries the pause of Skyberga to the person's Chrome. Only the server talks to the extension there,
// so the server is asked to cut what is going on and to hold the rest until the person continues.
import type { call } from '../../../atlas/client.ts'

/** The server lets go of a hold it has not heard about for 60 s. */
const RENEW_MS = 20_000
/** The server answers within 3 s; this leaves room for the way there and back. */
const ANSWER_MS = 5000

export function createChromeHold(request: typeof call, renewMs = RENEW_MS) {
  let renewal: ReturnType<typeof setInterval> | undefined
  /** One at a time and in order: a late renewal must not hold Chrome again after it was let go. */
  let last: Promise<unknown> = Promise.resolve()

  function ask(held: boolean) {
    const answer = last.then(() =>
      request<{ stopped?: boolean }>(
        'PUT',
        '/mexerica-chrome/hold',
        { held },
        { retry: false, timeoutMs: ANSWER_MS },
      ),
    )

    last = answer.catch(() => {})

    return answer
  }

  return {
    /** Rejects when it is not known that Chrome stopped. */
    async stop(): Promise<void> {
      clearInterval(renewal)
      renewal = setInterval(() => void ask(true).catch(() => {}), renewMs)
      const { stopped } = await ask(true)

      if (!stopped) throw new Error('Chrome did not confirm that it stopped')
    },
    go() {
      clearInterval(renewal)
      // Unheard, the hold ends by itself on the server.
      ask(false).catch(() => {})
    },
  }
}
