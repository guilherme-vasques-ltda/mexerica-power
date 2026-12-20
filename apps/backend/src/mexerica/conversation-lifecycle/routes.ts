import { getReadableConversation } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { agent } from '@/routes/agent/router'
import { readTeamIdCandidate, resolveVerifiedTeamId } from '@/routes/agent/team-scope'

import { ConversationLifecycleInputError, lifecycleOf, planLifecycleUpdate } from './lifecycle'
import { activeAutomationsForConversation, setConversationLifecycle } from './store'

import type { AgentConversation } from '@/lib/agent/db'
import type { Context } from 'hono'

/** Same rule as archiving: the owner, or a participant in a Task for themselves. */
function canChangeLifecycle(conversation: AgentConversation, userId: string): boolean {
  if (conversation.userId === userId) return true

  return conversation.kind !== 'channel' && Boolean(conversation.participantIds?.includes(userId))
}

async function lifecycleConversation(
  c: Context,
  teamIdCandidate: unknown,
): Promise<{ conversation: AgentConversation; userId: string }> {
  const userId = c.get('userId') as string
  const sessionId = c.req.param('sessionId') ?? ''
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c, teamIdCandidate))
  const conversation = await getReadableConversation(sessionId, userId, teamId)

  if (!conversation || !canChangeLifecycle(conversation, userId))
    throw new AppError(404, 'not_found', 'Conversation not found')

  return { conversation, userId }
}

agent.get('/conversations/:sessionId/lifecycle', async (c) => {
  const { conversation, userId } = await lifecycleConversation(c, undefined)
  const activeAutomations = await activeAutomationsForConversation(conversation.sessionId)

  return c.json({
    lifecycle: lifecycleOf(conversation, userId),
    activeAutomations,
  })
})

agent.put('/conversations/:sessionId/lifecycle', async (c) => {
  const raw: unknown = await c.req.json().catch(() => null)
  const now = new Date()
  let planned

  try {
    planned = planLifecycleUpdate(raw, now)
  } catch (err) {
    if (err instanceof ConversationLifecycleInputError)
      throw new AppError(400, 'invalid_request', err.message)
    throw err
  }
  const body = raw as { teamId?: unknown }
  const { conversation, userId } = await lifecycleConversation(c, body.teamId)
  const lifecycle = await setConversationLifecycle(conversation.sessionId, userId, planned, now)

  if (!lifecycle) throw new AppError(404, 'not_found', 'Conversation not found')

  return c.json({ lifecycle })
})
