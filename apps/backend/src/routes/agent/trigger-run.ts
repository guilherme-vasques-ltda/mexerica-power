// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { trackAgentProducer } from '@/lib/agent/producer-drain'
import { heldOver } from '@/mexerica/queue-delivery/holds'

import { executeAgentForTrigger } from './trigger-run-execute'

import type { TriggerRunParams } from './trigger-run-execute'

export type { TriggerRunParams, AgentRunFrameSink } from './trigger-run-execute'

export function runAgentForTrigger(params: TriggerRunParams) {
  return trackAgentProducer(() =>
    executeAgentForTrigger(params).finally(() => {
      heldOver(params.conversationOwnerUserId ?? params.userId, params.sessionId, params.messages)
    }),
  )
}
