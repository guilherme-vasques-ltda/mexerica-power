import { FailureRow } from '../../components/agent/panel/FailureRow'

import { failureText } from './reason'

import type { FailureReason } from './reason'

/** The line under a message a Bot could not answer: why, in plain words, and Try again. */
export function BotChatFailure({
  reason,
  onRetry,
}: {
  reason: FailureReason
  onRetry?: () => void
}) {
  return <FailureRow onRetry={onRetry}>{failureText(reason)}</FailureRow>
}
