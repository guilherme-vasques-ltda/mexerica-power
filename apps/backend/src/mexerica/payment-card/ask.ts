// The card the server itself asks with right before a payment, or anything done again, leaves.
import { body } from '../berga/sent-line'
import { askChatCardOutcome, defaultAccessCardDeps } from '../computer-access/access-card'
import { COMMAND_CARD_WAIT_MS } from '../computer-access/command-approval'

import { paymentDetails } from './details'

import type { PaymentDetails, PaymentNotice } from './details'

const MAX_SENT = 4000

/** What the server's own card shows of a payment it holds: the request goes with it. */
export function heldPayment(
  tool: string,
  args: unknown,
  notice: PaymentNotice,
  service?: string,
): PaymentDetails | undefined {
  const payment = paymentDetails(tool, args, service)
  const sent = body(args)

  return (
    payment && {
      ...payment,
      sent: sent.length > MAX_SENT ? `${sent.slice(0, MAX_SENT)}…` : sent,
      notice,
    }
  )
}

/** `line` says it all to an app that does not draw `payment`. */
export const askPayment = (
  who: { userId: string; sessionId: string },
  line: string,
  payment?: PaymentDetails,
) =>
  askChatCardOutcome(
    who,
    {
      toolName: 'confirm_again',
      deviceId: 'again',
      access: 'command',
      line,
      phoneLine: line,
      ...(payment && { payment }),
    },
    { ...defaultAccessCardDeps, timeoutMs: COMMAND_CARD_WAIT_MS },
  )
