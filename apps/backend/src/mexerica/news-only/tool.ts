// MEP-1768: how the agent says a run of a `news` automation found nothing new. Listed only where such
// an automation runs, so the tools stay the same from turn to turn, and refused in any other turn.
import { z } from 'zod'

import { agentTriggers } from '@/lib/agent/trigger-db'
import { channelsOf } from '@/lib/claude-code-preview/preview-prompt-channels'
import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { logError } from '@/lib/observability'
import { sanitizeCheckpointSummary } from '@/mexerica/session-checkpoint'

import { NO_NEWS_TOOL } from './tool-name'
import { recordNoNews } from './turn'

import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'

const schema = z.object({
  label: z.string().max(200).optional().describe('Short step label in the conversation language.'),
  reason: z
    .string()
    .min(1)
    .max(1000)
    .describe(
      "One line in the owner's language: what you checked and that nothing changed. It is kept in the automation's history.",
    ),
})

const NOT_HERE =
  'Not recorded: this turn is not a run of an automation that speaks only when there is news, or someone wrote during it. Answer as usual.'

async function findsAutomation(ctx: PreviewToolContext): Promise<boolean> {
  const channels = await channelsOf(ctx.sessionId)
  const trigger = await agentTriggers().findOne(
    {
      userId: ctx.conversationOwnerUserId ?? ctx.userId,
      teamId: ctx.teamId,
      targetSessionId: { $in: [ctx.sessionId, ...channels.map((channel) => channel.sessionId)] },
      notifyMode: 'news',
    },
    { projection: { _id: 1 } },
  )

  return trigger !== null
}

/** A failed look leaves the tool out, so the person is told as usual and the other tools stand. */
function runsHere(ctx: PreviewToolContext): Promise<boolean> {
  return findsAutomation(ctx).catch((error: unknown) => {
    logError('mexerica.news_only.tool_lookup_failed', error, { session_id: ctx.sessionId })

    return false
  })
}

export async function newsOnlyToolModule(ctx: PreviewToolContext): Promise<PreviewToolModule> {
  if (!(await runsHere(ctx))) return { definitions: [], handlers: () => ({}) }

  return {
    definitions: [
      {
        name: NO_NEWS_TOOL,
        description:
          'End this automation run quietly: nothing new since the earlier runs. The owner is not notified and the run stays in the history with your reason. ' +
          'Only for a run of an automation set to speak only when there is news. Never call it after an error, when you could not check, or when the owner has something to decide.',
        inputSchema: toolInputJsonSchema(schema),
      },
    ],
    handlers: (ctx) => ({
      [NO_NEWS_TOOL]: async (args) => {
        const data = schema.safeParse(args)
        const reason = data.success ? sanitizeCheckpointSummary(data.data.reason) : ''

        if (!reason) return toolError('Pass `reason`: one line on what you checked.')
        const { sessionId, teamId, turnKey, callerTurnKey } = ctx

        if (!turnKey || (callerTurnKey && callerTurnKey !== turnKey)) return toolError(NOT_HERE)
        if (!(await recordNoNews({ sessionId, teamId, turnKey }, reason)))
          return toolError(NOT_HERE)

        return toolResult({ recorded: true, next: 'End the turn now, without a summary.' })
      },
    }),
  }
}
