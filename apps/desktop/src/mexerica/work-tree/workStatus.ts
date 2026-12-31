import { attentionInputRequests, waitingInputRequests } from '../../lib/agentInputRequests.ts'
import { runtimeBackgroundRunning, runtimeTurnActive } from '../../lib/runtimeExecution.ts'
import { awaitsToolApproval } from '../../lib/subAgentState.ts'

import type { AgentConversation } from '../../api/agent-types.ts'
import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'
import type { SubAgentState } from '../../lib/subAgentState.ts'

/** `waiting` asks the viewer and `paused` waits on something else; `done` needs proof. */
export type WorkStatus = SubAgentState | 'paused' | 'blocked' | 'failed' | 'review' | 'unconfirmed'

type Conversation = Pick<
  AgentConversation,
  'inputRequests' | 'botOnboarding' | 'checkpoint' | 'taskReport'
>

type Outcome = { stopReason?: string; result?: { stopReason?: string } | null; error?: unknown }

const stopped = (runtime: RuntimeExecution | undefined) =>
  ['disconnected', 'unknown', 'interrupted', 'unsupported'].includes(runtime?.state ?? '') ||
  ['stopped', 'interrupted', 'resume_disconnected'].includes(runtime?.phase ?? '')

const RECORDED = {
  waiting: 'paused',
  ready: 'review',
  blocked: 'blocked',
  failed: 'failed',
  done: 'done',
  working: 'unconfirmed',
} as const

/** The newer of the two records the server keeps, which outlive the runtime's own state. */
function recordOf({ taskReport, checkpoint }: Conversation): WorkStatus | undefined {
  const later =
    checkpoint && (!taskReport || Date.parse(checkpoint.updatedAt) > Date.parse(taskReport.at))
  const status = later ? checkpoint.status : taskReport?.status

  return status && RECORDED[status]
}

export function workStatusOf(
  conversation: Conversation,
  runtime: RuntimeExecution | undefined,
): WorkStatus {
  if (waitingInputRequests(conversation).length > 0 || awaitsToolApproval(runtime)) return 'waiting'
  if (runtimeTurnActive(runtime) || runtimeBackgroundRunning(runtime)) return 'running'
  const outcome = (runtime?.lastOutcome ?? undefined) as Outcome | undefined

  if (['failed', 'resume_failed'].includes(runtime?.phase ?? '') || outcome?.error) return 'failed'
  // A snoozed question is still open.
  if (attentionInputRequests(conversation).length > 0) return 'paused'
  const recorded = recordOf(conversation)

  if (recorded) return recorded
  if (stopped(runtime)) return 'unconfirmed'

  return (outcome?.result?.stopReason ?? outcome?.stopReason) === 'end_turn'
    ? 'done'
    : 'unconfirmed'
}
