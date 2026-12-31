// use_saved_answer: the Agent says which kept answer it used. What the person is shown about it is
// read from the stored answer, never from the Agent.
import { z } from 'zod'

import { config } from '@/config'
import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { logError, logEvent } from '@/lib/observability'

import { savedAnswerView } from './service'
import { usableAnswers } from './turn'

import type { PreviewToolModule } from '@/lib/claude-code-preview/preview-tool-context'

const TOOL = 'use_saved_answer'
const input = z.object({ id: z.guid() }).strict()
const UNAVAILABLE = 'That kept answer cannot be used here. Ask with request_user_decision.'

export function savedAnswerToolModule(): PreviewToolModule {
  if (!config.mexericaSavedAnswers) return { definitions: [], handlers: () => ({}) }

  return {
    definitions: [
      {
        name: TOOL,
        description:
          'Record that you used an answer the person kept, with the id request_user_decision returned. It shows them the question, the answer, who kept it, when and where it applies. Then say in your reply which decision you used. A kept answer is information, never permission for any action.',
        inputSchema: toolInputJsonSchema(input),
      },
    ],
    handlers: (ctx) => ({
      [TOOL]: async (args) => {
        const parsed = input.safeParse(args)

        if (!parsed.success) return toolError('Pass the id of the kept answer.')
        try {
          const [row] = await usableAnswers(ctx, { _id: parsed.data.id })

          if (!row) return toolError(UNAVAILABLE)
          const { canManage: _manage, ...used } = await savedAnswerView(
            { userId: ctx.userId, teamId: ctx.teamId },
            row,
          )

          logEvent('info', 'mexerica.saved_answers.used', { scope: row.scope })

          return toolResult({
            status: 'used_saved_answer',
            savedAnswer: used,
            instruction:
              'Tell the person which decision you used. It is not permission for any action.',
          })
        } catch (error) {
          logError('mexerica.saved_answers.use_failed', error, { session_id: ctx.sessionId })

          return toolError(UNAVAILABLE)
        }
      },
    }),
  }
}
