// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { runtimeAllows } from '../../../lib/runtimeExecution.ts'
import { queuesFirst } from '../../../mexerica/queue/queue-first.ts'

import type { AgentApprovalCard } from '../../../api/agent-input-request'
import type { Message } from './model'
import type { RuntimeExecution } from '../../../lib/runtimeExecution.ts'

/** Only a card's answer names a question; it waits for its own turn rather than
 * steering, as do queued sends and special turn kinds. An explicit `steer` mode
 * bypasses queue-first when the runtime accepts steering. */
export function routeSend(
  runtimeState: RuntimeExecution | undefined,
  turnKind: Message['turnKind'] | undefined,
  questionId: string | undefined,
  mode?: 'queue' | 'steer',
): { steer: boolean; decisionReplyTo?: string } {
  const steer =
    mode !== 'queue' &&
    (mode === 'steer' || !queuesFirst()) &&
    runtimeAllows(runtimeState, 'steer') &&
    !runtimeAllows(runtimeState, 'reply') &&
    !turnKind &&
    !questionId

  return steer || turnKind || !questionId ? { steer } : { steer, decisionReplyTo: questionId }
}

/** A message can join the server queue while the approval is waiting. */
export function canQueuePastApproval(cards: readonly AgentApprovalCard[] | undefined): boolean {
  return (
    cards?.some(
      (card) =>
        card.status === 'waiting' && card.canAnswer && (card.canQueueMessage ?? card.chatClosable),
    ) === true
  )
}
