import { Hono } from 'hono'
import { z } from 'zod'

import { getReadableConversation } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'

import { fromSignedInApp } from '../owner-typed'

import { muteSuggestion, suggestAnswer } from './answer-suggestions'

import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

type Env = { Variables: AuthVariables }

const muteBody = z.object({ muted: z.boolean() }).strict()
const PATH = '/conversations/:sessionId/decisions/:requestId/suggestion'

/** Berga's suggested answer to an open question: read and silenced only by its owner, signed in. */
export function createAnswerSuggestionRoutes(
  resolveTeam: (c: Context<Env>) => Promise<string | undefined>,
) {
  const routes = new Hono<Env>()

  async function owned(c: Context<Env>) {
    const userId = c.get('userId')
    const sessionId = c.req.param('sessionId') ?? ''
    const requestId = c.req.param('requestId') ?? ''
    const teamId = await resolveTeam(c)
    const conversation = await getReadableConversation(sessionId, userId, teamId)

    if (!conversation?.teamId || requestId.length > 200)
      throw new AppError(404, 'not_found', 'Conversation not found')
    if (conversation.userId !== userId || !fromSignedInApp(c))
      throw new AppError(403, 'forbidden', 'Only the owner sees suggested answers')

    return { conversation, requestId }
  }

  routes.get(PATH, async (c) => {
    const { conversation, requestId } = await owned(c)

    return c.json({ version: 1, suggestion: await suggestAnswer(conversation, requestId) })
  })

  routes.post(PATH, async (c) => {
    const { conversation, requestId } = await owned(c)
    const body = muteBody.safeParse(await c.req.json().catch(() => null))

    if (!body.success) throw new AppError(400, 'invalid_request', 'muted must be a boolean')
    if (!(await muteSuggestion(conversation, requestId, body.data.muted)))
      throw new AppError(409, 'suggestion_unavailable', 'There is no suggestion for this question')

    return c.json({ ok: true, muted: body.data.muted })
  })

  return routes
}
