// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { hasBeenAnswered } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'

import type { QueueableChat } from './session-queue-turn'

type Send = Omit<QueueableChat, 'snapshot'>

/** A new message, not a continuation or a reply. */
export function freshSend({ body, ...args }: Send): boolean {
  return (
    !args.readOnlyResume &&
    !body.resume &&
    !body.resumeReason &&
    !body.continueAfterInterruption &&
    args.clientView.at(-1)?.role === 'user'
  )
}

/**
 * A message sent again after its answer was lost. Read this under the session
 * claim, so the first turn cannot finish in between.
 */
export async function isAnsweredResend(args: Send): Promise<boolean> {
  const message = args.clientView.at(-1)

  if (!message || args.context.decisionReplyTo || !freshSend(args)) return false

  if (typeof message.id !== 'string' || !message.id)
    throw new AppError(400, 'invalid_request', 'A message needs an id')

  return hasBeenAnswered(args.body.id, args.runOwnerUserId, message.id)
}
