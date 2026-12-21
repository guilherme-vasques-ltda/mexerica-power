import { z } from 'zod'

import { bodyField, optionsField, questionField } from '@/lib/agent/tools-skilled/decision-fields'
import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { label } from '@/lib/claude-code-preview/preview-tools/channel-members'
import { decisionToolModule } from '@/lib/claude-code-preview/preview-tools/decisions'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { redactSecrets } from '@/lib/secrets/scan'
import { topicDecisionCategories } from '@/mexerica/bot-topics/contract'
import { botTopicRelayTools } from '@/mexerica/bot-topics/relay-tools'
import { ANSWER_TOPIC_QUESTION_TOOL } from '@/mexerica/bot-topics/relay-types'

import { authorizedTopicTurn } from './topic-turn'

import type { ChatGrant } from './actions'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { McpSurface, ToolHandler } from '@/lib/mcp/protocol'

const decision = z
  .object({
    category: z.enum(topicDecisionCategories),
    label,
    question: questionField,
    body: bodyField,
    options: optionsField.optional(),
  })
  .strict()

const decisionDefinition = {
  name: 'request_user_decision',
  description:
    'Ask the owner for an ordinary choice, approval, or risk tradeoff in this private topic.',
  inputSchema: toolInputJsonSchema(decision),
}

function topicDecision(ctx: PreviewToolContext): ToolHandler {
  return async (args) => {
    const input = decision.safeParse(args)

    if (!input.success) return toolError('Invalid private topic decision.')
    const { label, question, body, options } = input.data
    const scan = await redactSecrets([label, question, body, ...(options ?? [])].join('\n'))

    if (scan.matches.length) return toolError('Invalid private topic decision.')
    const request = decisionToolModule().handlers(ctx).request_user_decision

    return request ? request(input.data) : toolError('A decision cannot be requested here.')
  }
}

export async function scopedEngineChat(
  ctx: PreviewToolContext,
  grant: ChatGrant,
  call: string | undefined,
  legacy: () => { surface: McpSurface; tools: Record<string, ToolHandler> },
): Promise<{ surface: McpSurface; tools: Record<string, ToolHandler> }> {
  const surface: McpSurface = {
    serverName: 'mexerica-engine',
    instructions: 'Use only the current private conversation.',
    toolDefinitions: [],
  }
  const allowed = () => authorizedTopicTurn(ctx, grant).catch(() => false)

  if (call === 'engine_authorize')
    return {
      surface,
      tools: {
        engine_authorize: async (args) =>
          Object.keys(args).length === 1 && args.runtimeId === grant.runtime && (await allowed())
            ? toolResult({ authorized: true })
            : toolError('This turn is unavailable.'),
      },
    }
  if (!(await allowed())) return { surface, tools: {} }
  const scope = grant.botTopicRelay?.scope
  const relay = await botTopicRelayTools(ctx)
  const tools = relay.handlers(ctx)

  if (scope === 'topic') {
    const clipped = { ...surface, toolDefinitions: [...relay.definitions, decisionDefinition] }

    return { surface: clipped, tools: { ...tools, request_user_decision: topicDecision(ctx) } }
  }
  const answer = tools[ANSWER_TOPIC_QUESTION_TOOL]

  if (scope === 'root') {
    const base = legacy()

    return {
      surface: {
        ...base.surface,
        toolDefinitions: [...base.surface.toolDefinitions, ...relay.definitions],
      },
      tools: { ...base.tools, ...tools },
    }
  }

  return answer && scope === 'answer'
    ? {
        surface: { ...surface, toolDefinitions: [...relay.definitions] },
        tools: {
          [ANSWER_TOPIC_QUESTION_TOOL]: (args) =>
            typeof args.questionId === 'string' &&
            grant.botTopicQuestionIds?.includes(args.questionId)
              ? answer(args)
              : Promise.resolve(toolError('Private topic relay unavailable.')),
        },
      }
    : { surface, tools: {} }
}
