import { z } from 'zod'

import { config } from '@/config'
import { getConversation } from '@/lib/agent/db'
import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import { DECISION_UI } from '../projects/decision-capability'
import { subjectKey } from '../projects/decision'
import { listDecisions } from '../projects/decision-store'
import { PROJECT_ID } from '../projects/schema'

import { alwaysLoaded } from './always-loaded'
import { ownerAsked } from './owner-asked'
import { privateTurn } from './private-turn'

import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'

const TOOL = 'berga_project_decision'
const input = z
  .object({
    action: z.enum(['show', 'prepare']),
    projectId: z.string().regex(PROJECT_ID).optional(),
    subject: z.string().trim().min(1).max(100).optional(),
  })
  .strict()

async function canOffer(ctx: PreviewToolContext) {
  return (
    config.projectNotes &&
    ctx.bergaRole === 'leader' &&
    ctx.turnOrigin === 'user' &&
    ctx.turnHuman === true &&
    ownerAsked(ctx) &&
    (ctx.conversationOwnerUserId ?? ctx.userId) === ctx.userId &&
    !ctx.skybergaChat &&
    !ctx.slackThread &&
    !ctx.botTopicAnswerOnly &&
    (!ctx.callerTurnKey || ctx.callerTurnKey === ctx.turnKey) &&
    (!ctx.callerTurnOrigin || ctx.callerTurnOrigin === 'user') &&
    ctx.uiCatalog?.includes(DECISION_UI) &&
    (await privateTurn(ctx))
  )
}

export async function offeredProjectDecisions(
  ctx: PreviewToolContext,
): Promise<PreviewToolModule[]> {
  if (!(await canOffer(ctx).catch(() => false))) return []

  return [
    {
      definitions: [
        alwaysLoaded({
          name: TOOL,
          description:
            'Show the current project decision in a live card. For a question or hypothesis always use show. Only when the owner explicitly asks to record or correct a decision, use prepare to open the human editor. This tool never writes. Use a project ID only when explicitly selected or confirmed by the owner. Do not guess a project by its display name or repeat chat card content.',
          inputSchema: toolInputJsonSchema(input),
        }),
      ],
      handlers: (turn) => ({
        [TOOL]: async (args) => {
          if (!(await canOffer(turn).catch(() => false)))
            return toolError('Private project decisions are unavailable.')
          const parsed = input.safeParse(args)

          if (!parsed.success) return toolError('Invalid project decision request.')
          const { userId, teamId, sessionId } = turn
          const conversation = await getConversation(sessionId, userId, teamId)
          const projectId = parsed.data.projectId ?? conversation?.mexericaProjectId
          const action =
            parsed.data.action === 'prepare' && config.projectDecisionWrites ? 'prepare' : 'show'

          if (!projectId) return toolResult({ status: 'decision_card', action })
          const rows = await listDecisions({ teamId, userId }, projectId).catch(() => null)

          if (!rows || !(await canOffer(turn).catch(() => false)))
            return toolError('Private project decisions are unavailable.')
          const subject = parsed.data.subject
          const matching = subject
            ? rows.filter(
                ({ current }) =>
                  current.decision && subjectKey(current.decision.subject) === subjectKey(subject),
              )
            : rows

          return toolResult({
            status: 'decision_card',
            action,
            projectId,
            ...(matching.length === 1
              ? { decisionId: matching[0]?.id, version: matching[0]?.current.version }
              : {}),
          })
        },
      }),
    },
  ]
}
