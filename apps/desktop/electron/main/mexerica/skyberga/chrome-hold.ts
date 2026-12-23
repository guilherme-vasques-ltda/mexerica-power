// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Carries the pause of Skyberga to the person's Chrome. Only the server talks to the extension there,
// so the server is asked to cut what is going on and to hold the rest until the person continues.
import type { call } from '../../../atlas/client.ts'

type Work = { teamId: string; conversationId: string }

/** The server lets go of a hold it has not heard about for 60 s. */
const RENEW_MS = 20_000
/** The server answers within 3 s; this leaves room for the way there and back. */
const ANSWER_MS = 5000

export function createChromeHold(
  request: typeof call,
  active: () => Work | null,
  renewMs = RENEW_MS,
) {
  let held: { work: Work; renewal: ReturnType<typeof setInterval> } | null = null
  /** One at a time and in order: a late renewal must not hold Chrome again after it was let go. */
  let last: Promise<unknown> = Promise.resolve()

  function ask({ teamId, conversationId }: Work, hold: boolean) {
    const send = () =>
      request<{ stopped?: boolean }>(
        'PUT',
        '/mexerica-chrome/hold',
        { teamId, conversationId, held: hold },
        { retry: false, timeoutMs: ANSWER_MS },
      )
    const answer = last.then(send)

    last = answer.catch(() => {})

    return answer
  }

  function go() {
    if (!held) return
    const { work, renewal } = held

    held = null
    clearInterval(renewal)
    // Unheard, the hold ends by itself on the server.
    ask(work, false).catch(() => {})
  }

  return {
    /** Rejects when it is not known that Chrome stopped. */
    async stop(): Promise<void> {
      go()
      const context = active()

      if (!context) return
      const work = { teamId: context.teamId, conversationId: context.conversationId }

      held = { work, renewal: setInterval(() => void ask(work, true).catch(() => {}), renewMs) }
      const { stopped } = await ask(work, true)

      if (!stopped) throw new Error('Chrome did not confirm that it stopped')
    },
    go,
  }
}
