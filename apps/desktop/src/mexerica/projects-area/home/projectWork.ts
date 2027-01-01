// A project's Trabalhos as a tree: what one of them started sits under it.
import { failureText, runtimeFailureReason } from '../../turn-failure/reason.ts'
import { growTree } from '../../work-tree/tree.ts'
import { workStatusOf } from '../../work-tree/workStatus.ts'

import { workGroupOf } from './work.ts'

import type { ProjectBot } from '../../../../shared/mexerica/project-home.ts'
import type { AgentConversation } from '../../../api/agent-types.ts'
import type { RuntimeExecution } from '../../../lib/runtimeExecution.ts'
import type { PartStatus } from '../../delegation-card/delegation.ts'
import type { WorkNode, WorkSubject } from '../../work-tree/tree.ts'
import type { AreaTask } from '../model.ts'

export type ProjectWork = WorkNode<WorkSubject & Partial<AgentConversation>>

const ROOT = ''

/** A Trabalho by its conversation, or by its own reference when it is kept in another service. */
export const workIdOf = (task: AreaTask) => task.sessionId ?? task.ref

/**
 * What the sidebar says wins, so a Trabalho never reads two ways. An answer that ended is to review
 * until the person marks it done; a part another Trabalho started is that one's to check.
 */
function statusOf(
  task: AreaTask,
  conversation: AgentConversation | undefined,
  live: RuntimeExecution | undefined,
  part: boolean,
): PartStatus {
  const group = workGroupOf(task)

  if (group === 'working') return 'running'
  if (group !== 'waiting' && conversation?.queued) return 'queued'
  if (group === 'ready') return 'done'
  if (group === 'stopped') return task.lifecycle?.snoozedUntil ? 'paused' : 'stopped'
  if (group !== 'review') return group
  const known = conversation ? workStatusOf(conversation, live) : 'unconfirmed'

  return !part && (known === 'done' || known === 'unconfirmed') ? 'review' : known
}

/** The project's own Agent is in no list of Agents, so its Trabalhos learn here who does them. */
const faceOf = (task: AreaTask, conversation: AgentConversation | undefined, own?: ProjectBot) =>
  !task.bot &&
  own &&
  (conversation?.credentialSource?.sessionId ?? conversation?.parentSessionId) === own.sessionId
    ? { ...own, id: own.sessionId }
    : { ...(task.bot ?? { id: workIdOf(task) }), name: task.who }

export function projectWork(
  tasks: readonly AreaTask[],
  conversations: readonly AgentConversation[],
  states: ReadonlyMap<string, RuntimeExecution>,
  own?: ProjectBot,
): ProjectWork[] {
  const byId = new Map(tasks.map((task) => [workIdOf(task), task]))
  const known = new Map(conversations.map((row) => [row.sessionId, row]))
  const children = new Map<string, ProjectWork['conversation'][]>()
  const parentOf = (id: string) => {
    const parent = known.get(id)?.parentSessionId

    return parent && byId.has(parent) ? parent : ROOT
  }

  for (const [sessionId, task] of byId) {
    const parent = parentOf(sessionId)
    const subject = known.get(sessionId) ?? {
      sessionId,
      title: task.title,
      lastActiveAt: task.lastActivityAt ?? '',
    }

    children.set(parent, [...(children.get(parent) ?? []), subject])
  }

  const nodes = growTree(ROOT, children, ({ sessionId }) => {
    const task = byId.get(sessionId)!
    const live = states.get(sessionId) ?? known.get(sessionId)?.runtimeState
    const state = statusOf(task, known.get(sessionId), live, parentOf(sessionId) !== ROOT)
    const reason = state === 'failed' ? runtimeFailureReason(live) : undefined

    return {
      state,
      face: faceOf(task, known.get(sessionId), own),
      ...(reason && { note: failureText(reason) }),
    }
  })

  // With parts still going there is nothing to review yet: only its own part is over.
  return nodes.map((node) =>
    node.state === 'review' && node.inside ? { ...node, state: 'done' } : node,
  )
}
