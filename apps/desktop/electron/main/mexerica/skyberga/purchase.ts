// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What happens at the fixed lock. A password and the Vault are always the person's. A purchase
// goes on only when their own last request asked for one, after three seconds to cancel it, and
// one request pays once.
import { careOf } from './careful-labels.ts'
import type { SessionDependencies } from './session-controller.ts'
import type { SkybergaHold } from './hold.ts'

export function createPurchase(
  session: () => string | undefined,
  hold: () => Pick<SkybergaHold, 'wait'>,
) {
  let request: { sessionId: string; text: string } | null = null
  const atLock: NonNullable<SessionDependencies['atLock']> = async (
    lock,
    { action, grant },
    signal,
    counted,
  ) => {
    const asked = request

    if (lock !== 'payment' || asked?.sessionId !== grant.sessionId) return 'left'
    const { pays, denies } = careOf(asked.text.normalize('NFKC').toLowerCase())

    if (!pays || denies) return 'left'
    // Filling in the form of the purchase pays nothing yet.
    if (action !== 'click') return 'go'
    if (!counted) {
      const held = await hold().wait(
        grant,
        { kind: 'send', count: 1, what: 'form', to: null },
        signal,
      )

      if (!held || typeof held === 'string') return 'cancelled'
    }
    // Another request, or this one already paid, while it counted.
    if (request !== asked || signal.aborted) return 'cancelled'
    request = null

    return 'go'
  }

  return {
    atLock,
    /** What the person themselves wrote or said, never what a screen or a Bot says. */
    asked(text: string) {
      const sessionId = session()

      request = sessionId ? { sessionId, text } : null
    },
  }
}
