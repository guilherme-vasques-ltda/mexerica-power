import { z } from 'zod'

import { PROJECT_ID } from '../projects/schema'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

export const deadlineRef = z
  .object({
    projectId: z.string().regex(PROJECT_ID),
    decisionId: z.string().regex(PROJECT_ID),
    version: z.number().int().positive().safe(),
  })
  .strict()

export type DeadlineRef = z.infer<typeof deadlineRef>

export function invalidDeadlineTurn(ctx: PreviewToolContext, data: unknown) {
  if (
    !data ||
    typeof data !== 'object' ||
    !('steps' in data) ||
    !Array.isArray(data.steps) ||
    !data.steps.some((step: { projectDeadline?: DeadlineRef }) => step.projectDeadline)
  )
    return false

  return Boolean(
    ctx.bergaRole !== 'leader' ||
    ctx.turnOrigin !== 'user' ||
    !ctx.turnHuman ||
    (ctx.callerTurnKey && ctx.callerTurnKey !== ctx.turnKey) ||
    (ctx.callerTurnOrigin && ctx.callerTurnOrigin !== 'user') ||
    (ctx.conversationOwnerUserId && ctx.conversationOwnerUserId !== ctx.userId) ||
    ctx.botTopicAnswerOnly ||
    ctx.slackThread ||
    ctx.skybergaChat,
  )
}
