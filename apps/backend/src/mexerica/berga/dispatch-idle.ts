// Whether a step's Task is at work, on its own or through the threads it started.
import { agentConversations } from '@/lib/agent/db/shared'

import { LIMITS } from './dispatch-store'

import type { BergaRequestDoc, StoredStep } from './dispatch-store'
import type { AgentConversation } from '@/lib/agent/db'

const DESCENDANT_DEPTH = 3
const DESCENDANTS_PER_LEVEL = 50

/** The threads the Task started, and theirs, one level at a time. */
async function* descendantLevels(doc: BergaRequestDoc, step: StoredStep) {
  let parents = [step.sessionId]

  for (let depth = 0; depth < DESCENDANT_DEPTH; depth++) {
    const children = await agentConversations()
      .find(
        { userId: doc.userId, teamId: doc.teamId, parentSessionId: { $in: parents } },
        { projection: { sessionId: 1 } },
      )
      .limit(DESCENDANTS_PER_LEVEL)
      .toArray()

    if (!children.length) return
    parents = children.map((child) => child.sessionId)
    yield parents
  }
}

/** The Task and every thread under it. */
export async function taskThreads(doc: BergaRequestDoc, step: StoredStep) {
  const ids = [step.sessionId]

  for await (const level of descendantLevels(doc, step)) ids.push(...level)

  return ids
}

/** Whether a thread the Task started, or one of theirs, has a run now: the Task is waiting on it, not stopped. */
async function descendantRunning(doc: BergaRequestDoc, step: StoredStep) {
  const { getActiveAgentRunsForSessions } = await import('@/lib/agent/run-store')

  for await (const level of descendantLevels(doc, step)) {
    const runs = await getActiveAgentRunsForSessions(
      level.map((sessionId) => ({ userId: doc.userId, sessionId })),
    )

    if (runs.some(Boolean)) return true
  }

  return false
}

/** Whether the Task, or a thread under it, has a run or a message waiting to run, or its paused turn waits for a person. */
export async function isBusy(doc: BergaRequestDoc, step: StoredStep) {
  const { hasPendingUserMessages } = await import('@/lib/agent/pending-messages')

  if (await hasPendingUserMessages(doc.userId, step.sessionId)) return true
  const { pauseGate } = await import('@/mexerica/turn-pause/admission')

  if (await pauseGate(step.sessionId)) return true
  const { getActiveAgentRunForSession } = await import('@/lib/agent/run-store')

  if (await getActiveAgentRunForSession(doc.userId, step.sessionId)) return true

  return descendantRunning(doc, step)
}

/** Whether a step's Task has gone quiet: no run of its own or of a thread under it, no question or queued message, and nothing new for the stall limit. */
export async function hasStopped(doc: BergaRequestDoc, step: StoredStep, task: AgentConversation) {
  const since = Math.max(
    task.lastActiveAt.getTime(),
    step.startedAt?.getTime() ?? 0,
    step.retriedAt?.getTime() ?? 0,
    step.repeat?.attempts.at(-1)?.startedAt.getTime() ?? 0,
    doc.resumedAt?.getTime() ?? 0,
  )

  if (Date.now() - since < LIMITS.stallMs) return false
  const { openInputRequests } = await import('@/lib/agent/db/pending-decision')

  if (openInputRequests(task).length) return false

  return !(await isBusy(doc, step))
}
