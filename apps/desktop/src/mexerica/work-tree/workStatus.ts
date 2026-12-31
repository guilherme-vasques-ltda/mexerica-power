import { attentionInputRequests, waitingInputRequests } from '../../lib/agentInputRequests.ts'
import { runtimeBackgroundRunning, runtimeTurnActive } from '../../lib/runtimeExecution.ts'
import { awaitsToolApproval } from '../../lib/subAgentState.ts'

import type { AgentConversation } from '../../api/agent-types.ts'
import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'
import type { SubAgentState } from '../../lib/subAgentState.ts'

/** `waiting` asks the viewer and `paused` waits on something else; `done` needs proof. */
export type WorkStatus = SubAgentState | 'paused' | 'blocked' | 'failed' | 'unconfirmed'

type Conversation = Pick<AgentConversation, 'inputRequests' | 'botOnboarding' | 'checkpoint'>

type Outcome = { stopReason?: string; result?: { stopReason?: string } | null; error?: unknown }

const outcomeOf = (runtime: RuntimeExecution | undefined) =>
  (runtime?.lastOutcome ?? undefined) as Outcome | undefined

const stopped = (runtime: RuntimeExecution | undefined) =>
  ['disconnected', 'unknown', 'interrupted', 'unsupported'].includes(runtime?.state ?? '') ||
  ['stopped', 'interrupted', 'resume_disconnected'].includes(runtime?.phase ?? '')

export function workStatusOf(
  conversation: Conversation,
  runtime: RuntimeExecution | undefined,
): WorkStatus {
  if (waitingInputRequests(conversation).length > 0 || awaitsToolApproval(runtime)) return 'waiting'
  if (runtimeTurnActive(runtime) || runtimeBackgroundRunning(runtime)) return 'running'
  const outcome = outcomeOf(runtime)

  if (['failed', 'resume_failed'].includes(runtime?.phase ?? '') || outcome?.error) return 'failed'
  // A snoozed question is still open.
  if (attentionInputRequests(conversation).length > 0) return 'paused'
  const checkpoint = conversation.checkpoint?.status

  if (checkpoint === 'waiting') return 'paused'
  if (checkpoint === 'blocked') return 'blocked'
  if (stopped(runtime)) return 'unconfirmed'
  if (outcome) {
    const ended = (outcome.result?.stopReason ?? outcome.stopReason) === 'end_turn'

    return ended && checkpoint !== 'working' ? 'done' : 'unconfirmed'
  }

  return checkpoint === 'done' ? 'done' : 'unconfirmed'
}

/**
 * The line under a conversation lists only recent work, and there a runtime at rest with
 * nothing against it still reads as finished. A lost, stopped or failed one never does.
 */
export function recentWorkStatusOf(
  conversation: Conversation,
  runtime: RuntimeExecution | undefined,
): WorkStatus {
  const status = workStatusOf(conversation, runtime)
  const atRest =
    status === 'unconfirmed' &&
    !stopped(runtime) &&
    ['idle', 'dormant'].includes(runtime?.state ?? '') &&
    !outcomeOf(runtime) &&
    conversation.checkpoint?.status !== 'working'

  return atRest ? 'done' : status
}
