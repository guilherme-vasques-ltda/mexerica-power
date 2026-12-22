import { agentConversations } from '@/lib/agent/db/shared'
import { plans } from '@/lib/agent/plans/collections'
import { todos } from '@/lib/agent/todos'
import { TURN_GUARD_FRAME } from '@/mexerica/turn-guards/frames'

import { adoptionNudge } from './policy'

import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/preview-agent-update'

type Scope = { teamId: string; sessionId: string; userId: string }
type ToolUpdate = Extract<PreviewAgentUpdate, { kind: 'tool' }>
type Emit = (frame: Record<string, unknown>) => void

const opensList = new Set(['todowrite', 'todo_write', 'update_plan', 'plan_update', 'write_todos'])

function createsList(update: ToolUpdate) {
  const tool = (update.acpCall?.tool ?? update.mcpToolId ?? update.title).toLowerCase()
  const action =
    update.rawInput && typeof update.rawInput === 'object' && 'action' in update.rawInput
      ? update.rawInput.action
      : undefined

  return (
    update.status === 'completed' &&
    (opensList.has(tool) || ((tool === 'todos' || tool.endsWith('__todos')) && action === 'add'))
  )
}

async function claimNudge({ teamId, sessionId, userId }: Scope): Promise<boolean> {
  const conversation = { teamId, sessionId, userId }
  const note = { teamId, taskId: sessionId, userId }
  const [row, latest, open, plan] = await Promise.all([
    agentConversations().findOne(conversation, {
      projection: { todoAdoptionRemindedAt: 1, 'mexericaTaskPlan.status': 1 },
    }),
    todos().findOne(note, { sort: { createdAt: -1 }, projection: { createdAt: 1 } }),
    todos().findOne({ ...note, doneAt: { $exists: false } }, { projection: { _id: 1 } }),
    plans().findOne(
      {
        teamId,
        sourceConversationId: sessionId,
        status: { $in: ['proposed', 'approved', 'executing'] },
      },
      { projection: { _id: 1 } },
    ),
  ])

  if (!row || open || plan) return false
  if (['proposed', 'active', 'paused'].includes(row.mexericaTaskPlan?.status ?? '')) return false
  if (row.todoAdoptionRemindedAt && (!latest || latest.createdAt <= row.todoAdoptionRemindedAt))
    return false
  const result = await agentConversations().updateOne(
    { ...conversation, todoAdoptionRemindedAt: row.todoAdoptionRemindedAt ?? { $exists: false } },
    { $set: { todoAdoptionRemindedAt: new Date() } },
  )

  return result.modifiedCount > 0
}

export function observeTodoAdoption(scope: Scope, emit: Emit, claim = claimNudge) {
  const seen = new Set<string>()
  let state = { calls: 0, reminded: false }
  let nativeList = false
  let pending: Promise<void> | undefined

  const observe = (update: ToolUpdate) => {
    if (
      !update.acpCall ||
      update.acpCall.didNotRun ||
      update.parentToolUseId ||
      (update.status !== 'completed' && update.status !== 'failed') ||
      seen.has(update.toolCallId)
    )
      return
    seen.add(update.toolCallId)
    nativeList ||= createsList(update)
    const next = adoptionNudge(state, nativeList)

    state = next
    if (next.remind)
      pending = claim(scope).then(
        (show) => {
          if (show && !nativeList) emit({ type: TURN_GUARD_FRAME, guard: 'organize-steps' })
        },
        () => undefined,
      )
  }

  // The agent reported its own checklist: no nudge to organize steps.
  const plan = () => {
    nativeList = true
  }

  return { observe, plan, flush: () => pending }
}
