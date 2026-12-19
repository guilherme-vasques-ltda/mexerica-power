// Mexerica (MEP-1207): trigger fire hook for scheduled zero-token gate checks.
// Manual, webhook, and event runs always bypass the gate.
import { logEvent } from '@/lib/observability'

import { evaluateScheduledGate } from './evaluate'

import type { ConversationTriggerRunKind } from '@/lib/agent/conversation-trigger-run'
import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { GateEvaluationContext, GateEvaluationResult } from './types'

export type TriggerGateOutcome =
  { run: true; result?: GateEvaluationResult } | { run: false; result: GateEvaluationResult }

export async function shouldRunScheduledTrigger(
  trigger: Pick<AgentTrigger, '_id' | 'userId' | 'scheduledGate'>,
  runKind: ConversationTriggerRunKind,
  overrides: Partial<Omit<GateEvaluationContext, 'ownerUserId' | 'source' | 'sourceId'>> = {},
): Promise<TriggerGateOutcome> {
  if (runKind !== 'scheduled' || !trigger.scheduledGate) {
    return { run: true }
  }
  const sourceId = trigger._id?.toHexString() ?? 'unknown'
  const result = await evaluateScheduledGate(trigger.scheduledGate, {
    ownerUserId: trigger.userId,
    source: 'trigger',
    sourceId,
    ...overrides,
  })

  if (result.decision === 'skip') {
    logEvent(
      result.errored ? 'warn' : 'info',
      result.errored ? 'agent.trigger.gate_error' : 'agent.trigger.skipped_by_gate',
      {
        trigger_id: sourceId,
        gate_kind: result.kind,
        reason: result.reason,
      },
    )

    return { run: false, result }
  }

  return { run: true, result }
}
