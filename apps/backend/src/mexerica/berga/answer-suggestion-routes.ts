import { Hono } from 'hono'
import { z } from 'zod'

import { getReadableConversation } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'

import { fromSignedInApp } from '../owner-typed'

import { muteSuggestion, suggestAnswer } from './answer-suggestions'
import { muteRequestPeriod, suggestAnswerV2 } from './request-period-suggestions'

import type { AuthedEnv } from '../bot-storage/access'
import type { Context } from 'hono'

const muteBody = z
  .object({ muted: z.boolean(), requestSource: z.string().max(200).optional() })
  .strict()
const PATH = '/conversations/:sessionId/decisions/:requestId/suggestion'

/** Berga's suggested answer to an open question: read and silenced only by its owner, signed in. */
export function createAnswerSuggestionRoutes(
  resolveTeam: (c: Context<AuthedEnv>) => Promise<string | undefined>,
) {
  const routes = new Hono<AuthedEnv>()

  async function owned(c: Context<AuthedEnv>) {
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
    c.header('Cache-Control', 'private, no-store')
    const { conversation, requestId } = await owned(c)

    if (c.req.query('suggestionVersion') === '2')
      return c.json({ version: 2, suggestion: await suggestAnswerV2(conversation, requestId) })

    return c.json({ version: 1, suggestion: await suggestAnswer(conversation, requestId) })
  })

  routes.post(PATH, async (c) => {
    const { conversation, requestId } = await owned(c)
    const body = muteBody.safeParse(await c.req.json().catch(() => null))

    if (!body.success) throw new AppError(400, 'invalid_request', 'muted must be a boolean')
    const { muted, requestSource } = body.data
    const applied = requestSource
      ? await muteRequestPeriod(conversation, requestId, muted, requestSource)
      : await muteSuggestion(conversation, requestId, muted)

    if (!applied)
      throw new AppError(409, 'suggestion_unavailable', 'There is no suggestion for this question')

    return c.json({ ok: true, muted })
  })

  return routes
}
