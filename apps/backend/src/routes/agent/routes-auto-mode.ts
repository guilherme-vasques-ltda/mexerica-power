import { getSessionBypass, setSessionBypass } from '@/lib/agent/auto-mode/store'
import {
  getConversationBySessionId,
  getReadableConversation,
  recordAgentEvent,
} from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { voiceSuspension } from '@/mexerica/voice/relay/suspension'

import { agent } from './router'
import { refuseAgentIntoReserved } from './reserved-guard'
import { resolveVerifiedTeamId } from './team-scope'

import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

// Desktop builds up to 0.77 ask this whether to show the permission-mode picker
// on the home composer. Standing rules are gone, so the list is always empty.
// Remove once those builds are no longer in use.
agent.get('/auto-mode/policy/rules', (c) => c.json({ enabled: true, rules: [] }))

// Full Access: a per-conversation switch that allows the runtime's permission
// requests without asking, for every participant's turn in the conversation.
// Only the owner sets it. A Task under a Bot reads the Bot's switch and is
// refused a change of its own (see auto-mode/store).
async function assertCanSetMode(sessionId: string, userId: string, bypass: boolean) {
  const conversation = await getConversationBySessionId(sessionId)

  if (!conversation || conversation.userId !== userId) {
    throw new AppError(404, 'not_found', 'Conversation not found')
  }
  if (bypass && conversation.botTopicOf)
    throw new AppError(409, 'invalid_request', 'A private topic cannot enable Full Access')
}

/**
 * Whose switch a viewer reads: the owner's, for anyone who may read the conversation, so a
 * member sees whether a teammate's Bot runs in Full Access. Anyone else is told it is not there.
 */
async function modeOwner(c: Context<{ Variables: AuthVariables }>, sessionId: string) {
  const userId = c.get('userId')
  const conversation = await getConversationBySessionId(sessionId)
  const notFound = new AppError(404, 'not_found', 'Conversation not found')

  if (!conversation) throw notFound
  await refuseAgentIntoReserved(c, sessionId)
  if (conversation.userId === userId) return userId
  const teamId = conversation.teamId && (await resolveVerifiedTeamId(c, conversation.teamId))

  if (!teamId || !(await getReadableConversation(sessionId, userId, teamId))) throw notFound

  return conversation.userId
}

agent.get('/auto-mode/bypass', async (c) => {
  const sessionId = c.req.query('sessionId')

  if (!sessionId) throw new AppError(400, 'invalid_request', 'sessionId is required')
  const owner = await modeOwner(c, sessionId)
  const bypass = await getSessionBypass(sessionId, owner)
  // Mexerica: why a switch that is on has no effect, for the apps to say so (additive).
  const suspended = bypass ? undefined : await voiceSuspension(sessionId, owner, c.get('userId'))

  return c.json({ enabled: true, bypass, ...(suspended ? { suspended } : {}) })
})

agent.put('/auto-mode/bypass', async (c) => {
  const userId = c.get('userId')
  const body = (await c.req.json().catch(() => ({}))) as { sessionId?: string; bypass?: boolean }

  if (!body.sessionId || typeof body.sessionId !== 'string' || typeof body.bypass !== 'boolean') {
    throw new AppError(400, 'invalid_request', 'sessionId and bypass are required')
  }
  await assertCanSetMode(body.sessionId, userId, body.bypass)
  await setSessionBypass(body.sessionId, userId, body.bypass)
  recordAgentEvent({
    conversationId: body.sessionId,
    userId,
    event: body.bypass ? 'auth.bypass_enabled' : 'auth.bypass_disabled',
  })

  return c.json({ ok: true, bypass: body.bypass })
})
