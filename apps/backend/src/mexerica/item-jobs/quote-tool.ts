import { z } from 'zod'

import { config } from '@/config'
import { getConversationBySessionId } from '@/lib/agent/db'
import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { memoryAudience } from '@/lib/claude-code-preview/preview-tools/memory-audience'
import { getTeamMembership } from '@/lib/identity'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { externalLinks } from '@/mexerica/internal-audience'
import { mongoProjectStore } from '@/mexerica/projects/store'
import { createDeliverableSchema } from '@/mexerica/projects/deliverables/schema'
import { createDeliverable } from '@/mexerica/projects/deliverables/service'
import { mongoDeliverableStore } from '@/mexerica/projects/deliverables/store'
import { botOf } from '@/mexerica/projects/deliverables/tool-bot'

import { isQuoteJob } from './quote-attempt'
import { noteUnconfirmedWrite, quoteReservation } from './quote-origin'
import { quoteProjectOf } from './quote-target'

import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { TriggerItem } from './item'
import type { AgentConversation } from '@/lib/agent/db/shared'

const NAME = 'project_deliverables'
const unavailable = () => toolError('This job cannot save a quote in its project.')
const input = z
  .object({
    action: z.literal('create'),
    purpose: z.literal('quote'),
    kind: z.literal('file').optional(),
    title: z.string(),
    content: z.string().trim().min(1),
  })
  .strict()

/** Only this job can write its quote. It does not get the general project tool's read API. */
export async function quoteToolModule(
  ctx: PreviewToolContext,
  job: AgentConversation,
): Promise<PreviewToolModule | null> {
  if (
    !config.mexericaProjectDeliverables ||
    ctx.agentRuntime === 'mexerica-engine' ||
    !job.projectBotId ||
    job.userId !== ctx.userId ||
    job.teamId !== ctx.teamId
  )
    return null
  const reservation = await quoteReservation(ctx)

  if (!reservation || !isQuoteJob(reservation, job)) return null

  return {
    definitions: [
      {
        name: NAME,
        description:
          'Create the one new internal quote for this order, while this job works on it. Do not approve, export or send it.',
        inputSchema: toolInputJsonSchema(input),
      },
    ],
    handlers: (current) => ({
      [NAME]: async (args: Record<string, unknown>) => {
        const parsed = input.safeParse(args)
        const { userId, teamId, sessionId, turnKey, callerTurnKey } = current

        if (!parsed.success)
          return toolError('Provide the quote title and non-empty text with purpose "quote".')
        if (
          userId !== ctx.userId ||
          teamId !== ctx.teamId ||
          sessionId !== ctx.sessionId ||
          !turnKey ||
          (callerTurnKey && callerTurnKey !== turnKey)
        )
          return unavailable()
        const document = createDeliverableSchema.safeParse({
          kind: 'file',
          title: parsed.data.title,
          content: parsed.data.content,
        })

        if (!document.success) return toolError('Use a short title and up to 200 KB of quote text.')
        let attempt: TriggerItem | undefined
        const couldNotSave = async () => {
          if (attempt) await noteUnconfirmedWrite(attempt)

          return unavailable()
        }

        try {
          const [row, latest, audience, membership, botId, links] = await Promise.all([
            quoteReservation(current),
            getConversationBySessionId(sessionId),
            memoryAudience(current, { internalDelegation: true }),
            getTeamMembership(userId, teamId),
            botOf(sessionId),
            externalLinks([sessionId]),
          ])

          if (
            !row?.quote?.project ||
            !latest ||
            !isQuoteJob(row, latest) ||
            latest.claudeCodePreviewContext?.activeTurnKey !== turnKey ||
            latest.claudeCodePreviewContext.activeTurnHuman
          )
            return unavailable()
          attempt = row
          if (!membership || !audience || links.has(sessionId) || botId !== row.quote.project.botId)
            return await couldNotSave()
          const project = await quoteProjectOf({ userId, teamId, targetSessionId: row.sessionId })

          if (
            !project ||
            project.projectId !== row.quote.project.projectId ||
            project.botId !== botId
          )
            return await couldNotSave()
          if (
            audience !== 'private' &&
            (await mongoProjectStore.get(teamId, project.projectId))?.visibility !== 'team'
          )
            return await couldNotSave()
          const saved = await createDeliverable(
            { projects: mongoProjectStore, store: mongoDeliverableStore, now: () => new Date() },
            { userId, teamId, role: membership.role },
            project.projectId,
            document.data,
            { botId, sessionId },
            { userId, teamId, sessionId, turnKey },
          )

          return toolResult({ saved: true, revision: saved.revision })
        } catch {
          return couldNotSave()
        }
      },
    }),
  }
}
