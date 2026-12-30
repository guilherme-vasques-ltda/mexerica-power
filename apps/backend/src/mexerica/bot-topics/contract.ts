import { z } from 'zod'

import { RELAY_ID } from './relay-types'

import type { ApiOperation } from '@/lib/api/registry'

export const topicDecisionCategories = ['preference', 'approval', 'risk_tradeoff'] as const

const path = '/agent/conversations/{sessionId}/topics'
const pathSchema = z.object({ sessionId: z.string().describe('The Bot’s main session id.') })

export const topicTeamSchema = z.object({ teamId: z.string().trim().min(1) }).strict()

export const topicCapabilities = ['model', 'instructions', 'repick_model'] as const
export const topicResultsCapability = 'quote_results'
const allTopicCapabilities = [...topicCapabilities, 'native_model', topicResultsCapability] as const

const topicModelSchema = z
  .object({
    runtimeId: z.string().regex(/^[A-Za-z0-9_-]{1,200}$/u),
    modelId: z.string().trim().min(1).max(500),
  })
  .strict()

export const createTopicSchema = topicTeamSchema.extend({
  model: topicModelSchema.optional(),
  from: z.string().trim().min(1).max(200).optional(),
  instructions: z.string().trim().max(2_000).optional(),
})
export const setTopicModelSchema = topicTeamSchema.extend({ model: topicModelSchema })
export const readTopicResultsSchema = topicTeamSchema.extend({
  channelId: z.string().trim().min(1).max(200),
  messageIds: z.array(z.string().regex(RELAY_ID)).min(1).max(200),
})
const topicSchema = z.object({
  sessionId: z.string(),
  title: z.string().describe('Empty until the new conversation has a title.'),
})
const questionSchema = z.object({
  question: z.string(),
  options: z.array(z.string()).optional(),
  multiSelect: z.boolean().optional(),
})
const decisionSchema = questionSchema.extend({
  id: z.string(),
  category: z.enum(topicDecisionCategories),
  questions: z.array(questionSchema).optional(),
  revision: z.number().int().describe('Sent back with an answer; a changed question refuses it.'),
})

export const botTopicOperations = [
  {
    operationId: 'agent.botTopics.list',
    method: 'get',
    path,
    pathSchema,
    querySchema: topicTeamSchema,
    tags: ['Agent conversations'],
    summary: 'List a private Bot’s topics',
    description:
      'Only the owner can list topics of an eligible private Bot. Topics require a provider that supports private topic notes.',
    auth: 'bearer',
    responseSchema: z.object({
      capabilities: z.array(z.enum(allTopicCapabilities)),
      nativeRuntimeId: z.string().optional(),
      topics: z.array(topicSchema.extend({ decisions: z.array(decisionSchema).optional() })),
    }),
  },
  {
    operationId: 'agent.botTopics.create',
    method: 'post',
    path,
    pathSchema,
    requestSchema: createTopicSchema,
    tags: ['Agent conversations'],
    summary: 'Start a blank topic with the same Bot',
    description: 'Creates an owner-only conversation linked to the Bot, without copying history.',
    auth: 'bearer',
    successStatus: 201,
    responseSchema: topicSchema,
  },
  {
    operationId: 'agent.botTopics.setModel',
    method: 'patch',
    path: `${path}/{topicId}`,
    pathSchema: pathSchema.extend({ topicId: z.string().describe('The topic’s session id.') }),
    requestSchema: setTopicModelSchema,
    tags: ['Agent conversations'],
    summary: 'Change the model of a topic that has not started',
    description:
      'Owner only. Accepted while the topic holds no message and nothing has run in it; refused with 409 afterwards.',
    auth: 'bearer',
    responseSchema: z.object({
      runtimeId: z.string(),
      runtimeLabel: z.string(),
      agentRuntime: z.string(),
    }),
  },
  {
    operationId: 'agent.botTopics.readResults',
    method: 'post',
    path: `${path}/results`,
    pathSchema,
    requestSchema: readTopicResultsSchema,
    tags: ['Agent conversations'],
    summary: 'Read selected topic results for a private draft',
    description:
      'Returns current quotes for verified result posts in the owner’s main chat. Has no effect on the draft or the chat.',
    auth: 'bearer',
    responseSchema: z.object({
      results: z.array(z.object({ messageId: z.string(), title: z.string(), text: z.string() })),
    }),
  },
] as const satisfies readonly ApiOperation[]
