import { z } from 'zod'

import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import {
  answerBotTopicQuestion,
  cancelBotTopicQuestion,
  RELAY_LIMIT,
  relayActor,
  sendBotTopicNote,
} from './relay'
import { ANSWER_TOPIC_QUESTION_TOOL, RELAY_ID } from './relay-types'
import { isBotTopicRoot, supportsTopicRuntime } from './root'

import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler } from '@/lib/mcp/protocol'

const label = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .describe('Short step label in the conversation language.')
const text = z.string().trim().min(1).max(RELAY_LIMIT)
const questionId = z.string().regex(RELAY_ID)
const send = z
  .object({
    label,
    text,
    kind: z.enum(['result', 'question']),
    requestKey: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .describe('Stable key for exactly this note. Reuse on retry.'),
  })
  .strict()
const answer = z.object({ label, questionId, text }).strict()
const cancel = z.object({ label, questionId }).strict()

const topicDefinitions = [
  {
    name: 'send_bot_topic_note',
    description:
      'Post one short result or information question from this private topic in the Bot’s main chat. Text only; no instructions to act, private history, secrets or approvals. Only an information question asks the Bot to reply. Do not send repeats.',
    inputSchema: toolInputJsonSchema(send),
  },
  {
    name: 'cancel_bot_topic_question',
    description:
      'Cancel a pending information question from this topic using the ID returned when it was sent. This does not remove the visible note.',
    inputSchema: toolInputJsonSchema(cancel),
  },
]
const botDefinition = {
  name: ANSWER_TOPIC_QUESTION_TOOL,
  description:
    'Answer one information question from your private topic. Use only its questionId from the verified message metadata. Provide a short factual answer; never forward another transcript, approve an action, or delegate work. The correct topic continues automatically.',
  inputSchema: toolInputJsonSchema(answer),
}
const unavailable = { definitions: [], handlers: () => ({}) } satisfies PreviewToolModule

function handler<T>(schema: z.ZodType<T>, run: (input: T) => Promise<unknown>): ToolHandler {
  return async (input) => {
    const parsed = schema.safeParse(input)

    if (!parsed.success) return toolError('Invalid private topic relay.')
    try {
      return toolResult(await run(parsed.data))
    } catch {
      return toolError('Private topic relay unavailable.')
    }
  }
}

export async function botTopicRelayTools(ctx: PreviewToolContext): Promise<PreviewToolModule> {
  const actor = await relayActor(ctx).catch(() => null)

  if (!actor || !(await supportsTopicRuntime(actor))) return unavailable
  // A project's side conversation (MEP-2961) never writes to its Agent's main chat.
  if (actor.projectVisit) return unavailable
  if (actor.botTopicOf) {
    return {
      definitions: topicDefinitions,
      handlers: (bound) => ({
        send_bot_topic_note: handler(send, ({ requestKey, kind, text }) =>
          sendBotTopicNote(bound, requestKey, kind, text),
        ),
        cancel_bot_topic_question: handler(cancel, ({ questionId }) =>
          cancelBotTopicQuestion(bound, questionId),
        ),
      }),
    }
  }
  if (!isBotTopicRoot(actor, ctx)) return unavailable

  return {
    definitions: [botDefinition],
    handlers: (bound) => ({
      [ANSWER_TOPIC_QUESTION_TOOL]: handler(answer, ({ questionId, text }) =>
        answerBotTopicQuestion(bound, questionId, text),
      ),
    }),
  }
}
