import { agentConversations } from '@/lib/agent/db/shared'
import { hasPendingUserMessages } from '@/lib/agent/pending-messages'
import { getActiveAgentRunForSession } from '@/lib/agent/run-store'
import { claimAgentRunForSession, conversationTurnInFlight } from '@/lib/agent/run-admission'
import { listPendingPreviewWaits } from '@/lib/claude-code-preview/decision-waiter'
import { AppError } from '@/lib/errors'

import { ENGINE } from './report'

import type { AgentConversation } from '@/lib/agent/db/shared'

export const busy = () =>
  new AppError(409, 'conversation_busy', 'Wait until the Bot and its tasks are idle.')

/** What is reserved while the topics of a Bot change: see bot-topics/reserve.ts. */
export const topicsOf = (botSessionId: string) => `topics:${botSessionId}`

type Work = Pick<
  AgentConversation,
  | 'userId'
  | 'sessionId'
  | 'agentRuntime'
  | 'runtimeId'
  | 'inputRequests'
  | 'claudeCodePreviewContext'
  | 'taskReport'
>

export function pendingWork(task: Work) {
  const context = task.claudeCodePreviewContext

  return Boolean(
    context?.activeTurnKey ||
    context?.activeScheduledTriggerId ||
    task.inputRequests?.some((request) => request.status === 'open') ||
    (task.taskReport && ['waiting', 'ready', 'blocked'].includes(task.taskReport.status)),
  )
}

async function tasks(bot: AgentConversation) {
  // A nested Bot owns its own work. Visit each Task only once.
  const work = new Map<string, Work>()
  let parents = [bot.sessionId]

  while (parents.length) {
    const children = await agentConversations()
      .find(
        {
          teamId: bot.teamId,
          parentSessionId: { $in: parents },
          kind: { $ne: 'channel' },
          avatar: { $exists: false },
          archivedAt: { $exists: false },
        },
        {
          projection: {
            userId: 1,
            sessionId: 1,
            agentRuntime: 1,
            runtimeId: 1,
            inputRequests: 1,
            claudeCodePreviewContext: 1,
            taskReport: 1,
          },
        },
      )
      .toArray()

    parents = []
    for (const child of children) {
      if (work.has(child.sessionId)) continue
      work.set(child.sessionId, child)
      parents.push(child.sessionId)
    }
  }

  return [...work.values()]
}

const checks = {
  tasks,
  claim: claimAgentRunForSession,
  running: async (owner: string, id: string) =>
    conversationTurnInFlight(id) || Boolean(await getActiveAgentRunForSession(owner, id)),
  queued: hasPendingUserMessages,
  approvals: listPendingPreviewWaits,
}

/**
 * For a way out of a Pi its team no longer has: nothing new starts there, so what waits for an
 * answer or in the queue goes along instead of keeping the Bot where it cannot answer.
 */
export const leavingChecks: typeof checks = {
  ...checks,
  tasks: async (bot) =>
    (await tasks(bot))
      .filter(({ runtimeId }) => runtimeId === bot.runtimeId)
      .map((task) => ({ ...task, inputRequests: undefined, taskReport: undefined })),
  queued: async () => false,
}

/** Reserve rather than stopping a turn. Hold the Bot and its tasks through the compare-and-set. */
export async function whileIdle<T>(
  bot: AgentConversation,
  change: () => Promise<T>,
  deps = checks,
  recover = false,
  /** Conversations that change with the Bot and must be idle too, read once none can be added. */
  topics?: () => Promise<Work[]>,
) {
  const releases: (() => void)[] = []
  const reserve = async (task: Work) => {
    if (pendingWork(task)) throw busy()
    const release = await deps.claim(task.userId, task.sessionId, true)

    if (!release) throw busy()
    releases.push(release)
    // The embedded host never holds permission waits. Its decision cards are
    // stored in inputRequests, checked above even after the profile is gone.
    const lost = recover && task.agentRuntime === ENGINE && task.runtimeId === bot.runtimeId

    if (
      (await deps.running(task.userId, task.sessionId)) ||
      (await deps.queued(task.userId, task.sessionId)) ||
      (!lost && (await deps.approvals(task.userId, task.sessionId)).length)
    )
      throw busy()
  }

  const holdTopics = async (list: () => Promise<Work[]>) => {
    const release = await deps.claim(bot.userId, topicsOf(bot.sessionId), true)

    if (!release) throw busy()
    releases.push(release)

    return list()
  }

  try {
    await reserve(bot)
    const moving = topics ? await holdTopics(topics) : []

    for (const task of [...moving, ...(await deps.tasks(bot))]) await reserve(task)

    return await change()
  } finally {
    for (const release of releases.toReversed()) release()
  }
}
