// use_saved_answer: the Agent says which kept answer it used. What the person is shown about it is
// read from the stored answer, never from the Agent.
import { z } from 'zod'

import { config } from '@/config'
import {
  presentedByRuntime,
  toolInputJsonSchema,
} from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { publishPreviewFrame } from '@/lib/claude-code-preview/run-frame-bridge'
import { toolError } from '@/lib/mcp/protocol'
import { logError, logEvent } from '@/lib/observability'

import { noteUsedAnswer } from './posted'
import { handOver, usableAnswers } from './turn'
import { viewsFor } from './view'

import type {
  PreviewToolContext,
  PreviewToolModule,
  PublishPreviewFrame,
} from '@/lib/claude-code-preview/preview-tool-context'

const TOOL = 'use_saved_answer'
const input = z.object({ id: z.guid() }).strict()
const UNAVAILABLE = 'That kept answer cannot be used here. Ask with request_user_decision.'

async function used(ctx: PreviewToolContext, id: string) {
  const [row] = await usableAnswers(ctx, { _id: id })
    .then(async (rows) => {
      await handOver(ctx, rows)

      return rows
    })
    .catch((error: unknown) => {
      logError('mexerica.saved_answers.use_failed', error, { session_id: ctx.sessionId })

      return []
    })

  if (!row) throw new Error(UNAVAILABLE)
  const { canManage: _manage, ...savedAnswer } = await viewsFor(ctx).view(row)

  // Only what the person sees of it: the answer itself was already handed over.
  await noteUsedAnswer(ctx, savedAnswer).catch((error: unknown) =>
    logError('mexerica.saved_answers.note_failed', error, { session_id: ctx.sessionId }),
  )
  logEvent('info', 'mexerica.saved_answers.used', { scope: row.scope })

  return {
    status: 'used_saved_answer',
    savedAnswer,
    instruction: 'Tell the person which decision you used. It is not permission for any action.',
  }
}

export function savedAnswerToolModule(
  publish: PublishPreviewFrame = publishPreviewFrame,
): PreviewToolModule {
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

        // The card is the runtime's own call: without these frames it stays hidden until a reload.
        return presentedByRuntime(publish, ctx, TOOL, parsed.data, () => used(ctx, parsed.data.id))
      },
    }),
  }
}
