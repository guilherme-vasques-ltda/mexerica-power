// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What happens at the fixed lock. A password and the Vault are always the person's. A button that
// pays asks first, whatever the words of the request were: "click there" on Pay is asked about as
// "pay this" is. Without a request, or with one not to pay, it is left alone. One request pays once.
import { careOf } from './careful-labels.ts'
import { paysNow } from './pay-labels.ts'
import { amountIn } from './step-activity.ts'
import type { SessionDependencies } from './session-controller.ts'
import type { SkybergaHold } from './hold.ts'

export function createPurchase(
  session: () => string | undefined,
  hold: () => Pick<SkybergaHold, 'wait' | 'takeChange'>,
) {
  type Request = { sessionId: string; text: string }
  let request: Request | null = null
  /** The one the step going out now is paying for. */
  let paying: Request | null = null
  const said = (text: string) => careOf(text.normalize('NFKC').toLowerCase())
  const wanted = (text: string) => said(text).pays && !said(text).denies
  const refused = (text: string) => said(text).pays && said(text).denies
  const atLock: NonNullable<SessionDependencies['atLock']> = async (
    lock,
    { action, grant, target },
    signal,
    counted,
  ) => {
    const asked = request

    if (lock !== 'payment' || asked?.sessionId !== grant.sessionId) return 'left'

    // Filling in the form of a purchase pays nothing yet, and is done only for who asked for one.
    if (action !== 'click') return wanted(asked.text) ? 'go' : 'left'
    if (refused(asked.text)) return 'left'
    // The yes of a list was to a payment only when the button said so.
    if (!counted || (!wanted(asked.text) && !paysNow(target.semantic.redactedLabel, false))) {
      const held = await hold().wait(
        grant,
        { kind: 'pay', what: 'form', to: amountIn(target.semantic.redactedLabel) },
        signal,
      )

      if (!held || typeof held === 'string') return 'cancelled'
    }
    // Another request, or this one already paid, while it was asked.
    if (request !== asked || signal.aborted) return 'cancelled'
    // A click that came alone is never tried again.
    paying = counted ? request : null
    request = null

    return 'go'
  }

  return {
    atLock,
    mayPay: () => request !== null && request.sessionId === session() && !refused(request.text),
    /** A step is over. One that surely never went out paid nothing, and may be tried again. */
    settled: (sent: boolean) => {
      if (!sent && paying?.sessionId === session()) request ??= paying
      paying = null
    },
    /** The app goes on by itself: nothing asked before is a reason to pay. */
    forget(this: void) {
      request = null
      paying = null
    },
    /** What the person themselves wrote or said, never what a screen or a Bot says. */
    asked(text: string) {
      const sessionId = session()

      // "Only 30" said to the question is still about that payment.
      if (hold().takeChange() === 'pay' && request?.sessionId === sessionId) return
      paying = null
      request = sessionId ? { sessionId, text } : null
    },
  }
}
