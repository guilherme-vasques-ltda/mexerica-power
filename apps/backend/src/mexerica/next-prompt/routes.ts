import { Hono } from 'hono'

import { getReadableConversation } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { readTeamIdCandidate, resolveVerifiedTeamId } from '@/routes/agent/team-scope'

import { supportsNextPrompt } from './policy'
import { setNextPromptGeneration } from './store'

import type { AuthVariables } from '@/middleware/auth'

export function createNextPromptRoutes(
  deps = {
    resolveTeam: resolveVerifiedTeamId,
    read: getReadableConversation,
    write: setNextPromptGeneration,
  },
) {
  const routes = new Hono<{ Variables: AuthVariables }>()

  routes.put('/conversations/:sessionId/next-prompt', async (c) => {
    const teamId = await deps.resolveTeam(c, readTeamIdCandidate(c))
    const userId = c.get('userId')
    const sessionId = c.req.param('sessionId')

    if (!teamId) throw new AppError(403, 'forbidden', 'Workspace membership is required')
    const conversation = await deps.read(sessionId, userId, teamId)

    if (!conversation) throw new AppError(404, 'not_found', 'Conversation not found')
    if (conversation.userId !== userId)
      throw new AppError(403, 'forbidden', 'Only the task owner can change suggestion generation')
    if (!supportsNextPrompt(conversation))
      throw new AppError(
        409,
        'next_prompt_unsupported',
        'This task does not support next-message suggestions',
      )
    const body: unknown = await c.req.json().catch(() => null)

    if (
      !body ||
      typeof body !== 'object' ||
      !('generationEnabled' in body) ||
      typeof body.generationEnabled !== 'boolean' ||
      Object.keys(body).length !== 1
    )
      throw new AppError(400, 'invalid_request', 'generationEnabled must be a boolean')

    if (!(await deps.write(sessionId, teamId, userId, body.generationEnabled)))
      throw new AppError(
        409,
        'next_prompt_unsupported',
        'This task does not support next-message suggestions',
      )

    return c.json({ version: 1 as const, generationEnabled: body.generationEnabled })
  })

  return routes
}
