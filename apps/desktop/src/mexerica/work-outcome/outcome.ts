import { planProgress } from '../bot-plan/plan.ts'
import { PROBLEMS, proofOf, proofRows } from '../run-proof/proof.ts'

import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'
import type { Message } from '../../components/agent/panel/model.ts'
import type { ToolPart } from '../../components/agent/panel/parts.ts'
import type { PlanSnapshot } from '../bot-plan/plan.ts'

const HANDOFF = new Set([
  'task',
  'agent',
  'berga_delegate',
  'create_thread',
  'dispatch_task',
  'send_message_to_thread',
])
const BOOKKEEPING = new Set([
  'skill',
  'plan',
  'plan_get',
  'plan_update',
  'todowrite',
  'updatetodos',
  'todolist',
  'updateplan',
  'writetodos',
  'request_user_decision',
])

const toolName = (tool: ToolPart) => tool.toolName.toLowerCase().split('__').at(-1) ?? ''

export function workActivity(turn: readonly Message[], runtime?: RuntimeExecution) {
  const tools = new Map<string, ToolPart>()

  for (const message of turn)
    for (const part of message.parts)
      if (part.type === 'tool' && !BOOKKEEPING.has(toolName(part))) tools.set(part.toolCallId, part)

  return {
    steps: tools.size,
    handoff: [...tools.values()].some((part) => part.subagent || HANDOFF.has(toolName(part))),
    background: Object.values(runtime?.asyncTasks ?? {}).some(
      (task) => task.toolCallId && tools.has(task.toolCallId),
    ),
    waiting: [...tools.values()].some((part) => part.state === 'approval-requested'),
    stopped: turn.some(
      (message) =>
        message.stoppedByUser || message.parts.some((part) => part.type === 'turn-interrupted'),
    ),
  }
}

export function usefulWork(
  activity: ReturnType<typeof workActivity>,
  plan: PlanSnapshot | null,
): boolean {
  return (
    activity.steps > 1 ||
    activity.handoff ||
    activity.background ||
    Boolean(plan && (plan.items.length > 1 || plan.partial))
  )
}

export function outcomeOf(
  message: Message,
  plan: PlanSnapshot | null,
  activity: ReturnType<typeof workActivity>,
  scope: { checkpoint: boolean; changedFiles: boolean; readyFiles: boolean; live: boolean },
) {
  const proof = !scope.live && proofOf(message)
  const rows = proof
    ? proofRows(proof).filter((row) => !scope.checkpoint || row.key !== 'saved')
    : []
  const alerts = rows.filter((row) => PROBLEMS.has(row.key))
  const progress = plan && planProgress(plan.items, plan.partial)
  const skipped = plan?.items.filter((item) => item.status === 'dropped').length ?? 0
  const left = Boolean(
    progress && (progress.partial || progress.total > progress.done || skipped > 0),
  )
  const results = rows.filter(
    (row) => row.key === 'saved' || (row.key === 'sent' && !activity.handoff),
  )
  const confirmed = scope.changedFiles || scope.readyFiles || results.length > 0

  return {
    useful: usefulWork(activity, plan),
    alerts,
    progress,
    left,
    skipped,
    confirmed,
    results,
    details: rows.filter(
      (row) =>
        row.key !== 'saved' && (row.key !== 'sent' || activity.handoff) && !PROBLEMS.has(row.key),
    ),
  }
}
