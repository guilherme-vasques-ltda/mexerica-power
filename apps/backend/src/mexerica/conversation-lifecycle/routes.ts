import { getReadableConversation } from '@/lib/agent/db'
import { attentionInputRequests } from '@/lib/agent/db/pending-decision'
import { loadLinks } from '@/lib/agent/db/resource-links'
import { getLocalActiveAgentRun } from '@/lib/agent/run-admission'
import { getActiveAgentRunsForSessions } from '@/lib/agent/run-store'
import { AppError } from '@/lib/errors'
import {
  parseTaskCompletionAction,
  updateAutomaticCompletion,
} from '@/mexerica/task-completion/member'
import { Hono } from 'hono'

import { ConversationLifecycleInputError, planLifecycleUpdate } from './lifecycle'
import { activeAutomationsForConversation, setConversationLifecycle } from './store'
import { viewerLifecycle } from './view'

import type { AgentConversation } from '@/lib/agent/db'
import type { Context } from 'hono'

/** The team a request acts in, verified by the agent router's team scope. */
export type ResolveLifecycleTeam = (c: Context, bodyTeamId: unknown) => Promise<string | undefined>

/** Same rule as archiving: the owner, or a participant in a Task for themselves. */
function canChangeLifecycle(conversation: AgentConversation, userId: string): boolean {
  if (conversation.userId === userId) return true

  return conversation.kind !== 'channel' && Boolean(conversation.participantIds?.includes(userId))
}

async function lifecycleConversation(
  c: Context,
  resolveTeam: ResolveLifecycleTeam,
  teamIdCandidate: unknown,
): Promise<{ conversation: AgentConversation; userId: string }> {
  const userId = c.get('userId') as string
  const sessionId = c.req.param('sessionId') ?? ''
  const teamId = await resolveTeam(c, teamIdCandidate)
  const conversation = await getReadableConversation(sessionId, userId, teamId)

  if (!conversation || !canChangeLifecycle(conversation, userId))
    throw new AppError(404, 'not_found', 'Conversation not found')

  return { conversation, userId }
}

/** Only the owner sees their open questions or a positive live-run signal. */
async function hasWorkInProgress(conversation: AgentConversation, userId: string) {
  if (conversation.userId !== userId || conversation.archivedAt) return false
  const { sessionId } = conversation

  return Boolean(
    attentionInputRequests(conversation).length ||
    getLocalActiveAgentRun(userId, sessionId) ||
    (await getActiveAgentRunsForSessions([conversation]).catch(() => []))[0],
  )
}

export function createConversationLifecycleRoutes(resolveTeam: ResolveLifecycleTeam) {
  const routes = new Hono()

  routes.get('/conversations/:sessionId/lifecycle', async (c) => {
    const { conversation, userId } = await lifecycleConversation(c, resolveTeam, undefined)
    const detail = c.req.query('taskCompletion') === 'true'
    const [activeAutomations, workInProgress] = await Promise.all([
      activeAutomationsForConversation(conversation.sessionId),
      detail ? false : hasWorkInProgress(conversation, userId),
    ])

    return c.json({
      lifecycle: await viewerLifecycle(conversation, userId, detail),
      activeAutomations,
      ...(workInProgress ? { workInProgress: true } : {}),
    })
  })

  routes.put('/conversations/:sessionId/lifecycle', async (c) => {
    const raw: unknown = await c.req.json().catch(() => null)
    const now = new Date()
    const body = raw as { teamId?: unknown } | null
    const automatic = parseTaskCompletionAction(raw)

    if (automatic) {
      const { conversation, userId } = await lifecycleConversation(c, resolveTeam, body?.teamId)
      const updated = await updateAutomaticCompletion(conversation, userId, automatic)

      await loadLinks([updated])

      return c.json({ lifecycle: await viewerLifecycle(updated, userId, true) })
    }
    let planned

    try {
      planned = planLifecycleUpdate(raw, now)
    } catch (err) {
      if (err instanceof ConversationLifecycleInputError)
        throw new AppError(400, 'invalid_request', err.message)
      throw err
    }
    const { conversation, userId } = await lifecycleConversation(c, resolveTeam, body?.teamId)
    const lifecycle = await setConversationLifecycle(conversation.sessionId, userId, planned, now)

    if (!lifecycle) throw new AppError(404, 'not_found', 'Conversation not found')

    return c.json({ lifecycle })
  })

  return routes
}
