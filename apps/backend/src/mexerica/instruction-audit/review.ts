import { z } from 'zod'

import { botInstructions } from '@/lib/agent/bot-instructions'
import { getReadableConversation } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'

import { isBerga } from '../berga/marker'

import { auditInstructions } from './audit'
import { activeProtections } from './protections'

const LIMIT = botInstructions.maxLength ?? 8_000

/** Room to say by how much a text is over the limit, without reading any size of it. */
export const REVIEW_MAX = LIMIT * 2

const reviewBody = z
  .object({ instructions: z.string().max(REVIEW_MAX), teamId: z.string().optional() })
  .strict()

export function readInstructionsToReview(body: unknown) {
  const read = reviewBody.safeParse(body)

  if (!read.success) throw new AppError(400, 'invalid_request', 'Invalid instructions to review')

  return read.data
}

/**
 * Reviews the text in the Bot editor, for whoever may save it: the Bot's owner. The text is
 * read and forgotten: never stored, logged or repeated in an answer or an error.
 */
export async function reviewBotInstructions(request: {
  sessionId: string
  userId: string
  teamId: string | undefined
  instructions: string
}) {
  const { sessionId, userId, teamId, instructions } = request
  const bot = await getReadableConversation(sessionId, userId, teamId)

  if (!bot?.avatar || bot.userId !== userId || isBerga(bot))
    throw new AppError(404, 'not_found', 'Bot not found')

  return {
    ...auditInstructions({ text: instructions, limit: LIMIT }),
    protections: await activeProtections(),
  }
}
