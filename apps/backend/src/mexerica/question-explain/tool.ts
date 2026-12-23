import { z } from 'zod'

import { findInputRequest } from '@/lib/agent/db/pending-decision'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import { explanationPending } from './record'
import { writeExplanation } from './store'

import type { ToolResult } from '@/lib/mcp/protocol'

const explanationField = z
  .string()
  .trim()
  .min(1)
  .max(2_000)
  .describe(
    [
      'Only when you are told the person asked for this question in plainer words: that explanation, passed alone. It changes nothing on the card and answers nothing.',
      'Write it in the language of the card for someone new to the subject: everyday words, short sentences, no jargon, acronyms, code or tool names. Say what you are asking and why it matters, what happens with each option by its name on the card, with any cost or anything that cannot be undone, and one short example from daily life. About 120 words at most.',
      'Be warm and respectful: never remark on the person, on what they know or on how simple this is, and do not choose for them.',
    ].join(' '),
  )

/** `update_user_decision` also takes the plainer words a person asked for. */
export function withExplanation<T extends Record<string, unknown>>(tools: T): T {
  const update = tools.update_user_decision as { inputSchema?: unknown } | undefined

  if (!(update?.inputSchema instanceof z.ZodObject)) return tools

  return {
    ...tools,
    update_user_decision: {
      ...update,
      inputSchema: update.inputSchema.extend({ explanation: explanationField.optional() }),
    },
  }
}

/**
 * While a person waits for the explanation the card holds still: the Bot writes it, and neither
 * changes nor withdraws the question. Null when the call is none of this.
 */
export async function explanationCall(
  asker: { sessionId: string; userId: string },
  requestId: string,
  patch?: Record<string, unknown>,
): Promise<ToolResult | null> {
  const { explanation, ...changes } = patch ?? {}

  if (typeof explanation === 'string') {
    if (Object.keys(changes).length > 0)
      return toolError('Pass `explanation` alone: the question and its options stay as they are.')

    return (await writeExplanation(asker, requestId, explanation))
      ? toolResult({
          ok: true,
          requestId,
          status: 'explained',
          note: 'The question is still open and nothing was decided. Do not do the work that depends on it. End your turn: the answer arrives as a new message.',
        })
      : toolError(
          'Nobody is waiting for an explanation of this question: it was already explained, answered or closed. Nothing is left to do for it.',
        )
  }
  const request = await findInputRequest(asker.sessionId, asker.userId, requestId)

  return request && explanationPending(request)
    ? toolError(
        'The person asked for this question in plainer words and is reading it now. First call update_user_decision with only `explanation`; the question and its options stay as they are until then.',
      )
    : null
}
