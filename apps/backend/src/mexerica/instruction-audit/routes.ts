import { z } from 'zod'

import { botInstructions } from '@/lib/agent/bot-instructions'
import { getReadableConversation } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { readTeamIdCandidate, resolveVerifiedTeamId } from '@/routes/agent/team-scope'

import { isBerga } from '../berga/marker'

import { auditInstructions } from './audit'
import { activeProtections } from './protections'

import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

const LIMIT = botInstructions.maxLength ?? 8_000

/** Room to say by how much a text is over the limit, without reading any size of it. */
export const REVIEW_MAX = LIMIT * 2

const reviewBody = z
  .object({ instructions: z.string().max(REVIEW_MAX), teamId: z.string().optional() })
  .strict()

/**
 * Reviews the text in the Bot editor, for whoever may save it: the Bot's owner. The text is
 * read and forgotten: never stored, logged or repeated in an answer or an error.
 */
export async function reviewBotInstructions(c: Context<{ Variables: AuthVariables }>) {
  const userId = c.get('userId')
  const body = reviewBody.safeParse(await c.req.json().catch(() => null))

  if (!body.success) throw new AppError(400, 'invalid_request', 'Invalid instructions to review')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c, body.data.teamId))
  const bot = await getReadableConversation(c.req.param('sessionId') ?? '', userId, teamId)

  if (!bot?.avatar || bot.userId !== userId || isBerga(bot))
    throw new AppError(404, 'not_found', 'Bot not found')

  return c.json({
    ...auditInstructions({ text: body.data.instructions, limit: LIMIT }),
    protections: await activeProtections(),
  })
}
