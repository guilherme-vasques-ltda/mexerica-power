import { FailureRow } from '../../components/agent/panel/FailureRow'

import { failureText } from './reason'

import type { UnansweredReason } from './reason'

/** The line under a message a Bot could not answer: why, in plain words, and Try again. */
export function BotChatFailure({
  reason,
  onRetry,
}: {
  reason: UnansweredReason
  onRetry?: () => void
}) {
  return <FailureRow onRetry={onRetry}>{failureText(reason)}</FailureRow>
}
