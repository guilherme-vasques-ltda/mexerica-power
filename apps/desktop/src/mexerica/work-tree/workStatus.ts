import { attentionInputRequests, waitingInputRequests } from '../../lib/agentInputRequests.ts'
import {
  isToolApproval,
  runtimeBackgroundRunning,
  runtimeTurnActive,
} from '../../lib/runtimeExecution.ts'

import type { AgentConversation } from '../../api/agent-types.ts'
import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'
import type { SubAgentState } from '../../lib/subAgentState.ts'

/** `waiting` asks the viewer, `queued` has yet to start and `paused` waits on something else; `done` needs proof. */
export type WorkStatus =
  SubAgentState | 'queued' | 'paused' | 'blocked' | 'failed' | 'review' | 'unconfirmed' | 'stopped'

type Conversation = Pick<
  AgentConversation,
  | 'inputRequests'
  | 'botOnboarding'
  | 'checkpoint'
  | 'taskReport'
  | 'approvalCards'
  | 'readOnly'
  | 'workExecution'
  | 'expiredApproval'
  | 'queued'
>

type Outcome = { stopReason?: string; result?: { stopReason?: string } | null; error?: unknown }

const RESUMING = ['resume_pending', 'resuming']

/** The runtime says the turn was cut short, which contradicts a stored `done`. */
function cutShort(runtime: RuntimeExecution | undefined) {
  const outcome = (runtime?.lastOutcome ?? undefined) as Outcome | undefined
  const reason = outcome?.result?.stopReason ?? outcome?.stopReason

  return (
    (reason !== undefined && reason !== 'end_turn') ||
    runtime?.state === 'interrupted' ||
    ['stopped', 'interrupted', 'resume_disconnected'].includes(runtime?.phase ?? '')
  )
}

/** An open question or approval: `waiting` only for a viewer who can answer it. */
function openAsk(conversation: Conversation, runtime: RuntimeExecution | undefined) {
  const cards = new Map(conversation.approvalCards?.map((card) => [card.waitId, card]))
  // A stored decision outranks a live request the runtime has not dropped yet.
  const live = (runtime?.requests ?? [])
    .filter(isToolApproval)
    .filter((request) => (cards.get(request.waitId)?.status ?? 'waiting') === 'waiting')
  const held = [...cards.values()].filter((card) => card.status === 'waiting')
  const questions = waitingInputRequests(conversation)

  if (questions.length + live.length + held.length === 0) return undefined
  const answers =
    questions.length > 0 ||
    held.some((card) => card.canAnswer) ||
    live.some((request) => !cards.has(request.waitId))

  return answers && !conversation.readOnly ? 'waiting' : 'paused'
}

const RECORDED = {
  waiting: 'paused',
  ready: 'review',
  blocked: 'blocked',
  failed: 'failed',
  done: 'done',
  working: 'unconfirmed',
} as const

/** The newer of the two records the server keeps, which outlive the runtime's own state. */
function recordOf({ taskReport, checkpoint }: Conversation) {
  const later =
    checkpoint && (!taskReport || Date.parse(checkpoint.updatedAt) > Date.parse(taskReport.at))
  const status = later ? checkpoint.status : taskReport?.status
  const at = later ? checkpoint.updatedAt : taskReport?.at

  return status && at ? { status: RECORDED[status] as WorkStatus, at: Date.parse(at) } : undefined
}

/** A turn that ended badly after the record, which outlives the runtime's state too. */
function endedBadlySince({ workExecution }: Conversation, at: number) {
  const turn = workExecution?.lastTurn

  return turn && turn.ended !== 'normal' && Date.parse(turn.at) > at ? turn.ended : undefined
}

export function workStatusOf(
  conversation: Conversation,
  runtime: RuntimeExecution | undefined,
): WorkStatus {
  const ask = openAsk(conversation, runtime)

  if (ask) return ask
  if (
    runtimeTurnActive(runtime) ||
    runtimeBackgroundRunning(runtime) ||
    RESUMING.includes(runtime?.phase ?? '')
  )
    return 'running'
  if (conversation.queued) return 'queued'
  const outcome = (runtime?.lastOutcome ?? undefined) as Outcome | undefined

  if (['failed', 'resume_failed'].includes(runtime?.phase ?? '') || outcome?.error) return 'failed'
  // A snoozed question is still open.
  if (attentionInputRequests(conversation).length > 0) return 'paused'
  const recorded = recordOf(conversation)
  const cut = cutShort(runtime)

  if (recorded) {
    if (recorded.status !== 'done') return recorded.status
    const ended = endedBadlySince(conversation, recorded.at)

    if (ended === 'failed') return 'failed'

    return ended || cut ? 'unconfirmed' : 'done'
  }
  // The person stopped it: only its phase says so, since the turn comes back idle.
  if (runtime?.phase === 'cancelled') return 'stopped'
  if (cut || conversation.expiredApproval) return 'unconfirmed'
  const lost = ['disconnected', 'unknown', 'unsupported'].includes(runtime?.state ?? '')
  const reason = outcome?.result?.stopReason ?? outcome?.stopReason

  if (!lost && reason === 'end_turn') return 'done'

  // The server keeps how the turn ended after the runtime forgot it.
  return conversation.workExecution?.lastTurn?.ended === 'failed' ? 'failed' : 'unconfirmed'
}
