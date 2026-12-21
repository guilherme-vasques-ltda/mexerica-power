import { unavailable } from './bindings.ts'

import type { EngineTool } from './turn.ts'

export const topicRelayVersion = 1
export const topicRelayMeta = 'ai.mexerica/botTopicRelay'
export type TopicRelayScope = 'topic' | 'root' | 'answer'

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function topicRelayScope(meta: Record<string, unknown>): TopicRelayScope | undefined {
  if (!Object.hasOwn(meta, topicRelayMeta)) return undefined
  const value = meta[topicRelayMeta]

  if (!record(value) || Object.keys(value).length !== 2 || value.version !== topicRelayVersion)
    throw unavailable()
  const { scope } = value

  if (scope !== 'topic' && scope !== 'root' && scope !== 'answer') throw unavailable()

  return scope
}

export type ToolDefinition = {
  description: string
  properties: Record<string, unknown>
  optional?: string[]
}

const text = (maxLength: number) => ({ type: 'string', minLength: 1, maxLength })
const bounded = (value: unknown, limit: number) =>
  typeof value === 'string' && Boolean(value.trim()) && value.length <= limit
const decisionCategories = ['preference', 'approval', 'risk_tradeoff']
const label = { ...text(100), description: 'A short step title in the person’s language.' }
const questionId = { type: 'string', minLength: 75, maxLength: 75 }
const isQuestionId = (value: unknown) =>
  typeof value === 'string' && /^topic-note-[a-f0-9]{64}$/u.test(value)
const isDecisionCategory = (value: unknown) =>
  typeof value === 'string' && decisionCategories.includes(value)

const topicTools = {
  send_bot_topic_note: {
    description:
      'Send a short result or information question to the main Bot chat. No instructions to act, secrets, transcripts or approvals.',
    properties: {
      label,
      text: text(600),
      kind: { type: 'string', enum: ['result', 'question'] },
      requestKey: { ...text(100), description: 'Use the same key if retrying this note.' },
    },
  },
  cancel_bot_topic_question: {
    description: 'Cancel an unanswered information question sent from this topic.',
    properties: { label, questionId },
  },
  request_user_decision: {
    description:
      'Ask the owner for a preference, approval or risk trade-off in this topic only. Give context and wait for the owner to answer. This tool grants no access.',
    properties: {
      label,
      category: { type: 'string', enum: decisionCategories },
      question: text(64),
      body: text(8000),
      options: { type: 'array', items: text(300), minItems: 2, maxItems: 5 },
    },
    optional: ['options'],
  },
} satisfies Record<string, ToolDefinition>

const answerTool = {
  answer_bot_topic_question: {
    description:
      'Give one short factual answer to a verified private topic question by its questionId. It is not an approval, instruction to act, or delegation.',
    properties: { label, questionId, text: text(600) },
  },
} satisfies Record<string, ToolDefinition>

export function scopedTopicTools(scope: TopicRelayScope): Record<string, ToolDefinition> {
  return scope === 'topic' ? topicTools : answerTool
}

function validOptions(value: unknown) {
  return (
    value === undefined ||
    (Array.isArray(value) &&
      value.length >= 2 &&
      value.length <= 5 &&
      value.every((option) => bounded(option, 300)))
  )
}

export function validTopicArguments(name: string, input: Record<string, unknown>) {
  if (!bounded(input.label, 100)) return false
  switch (name) {
    case 'send_bot_topic_note':
      return (
        bounded(input.text, 600) &&
        bounded(input.requestKey, 100) &&
        (input.kind === 'result' || input.kind === 'question')
      )
    case 'cancel_bot_topic_question':
      return isQuestionId(input.questionId)
    case 'answer_bot_topic_question':
      return isQuestionId(input.questionId) && bounded(input.text, 600)
    case 'request_user_decision':
      return (
        isDecisionCategory(input.category) &&
        bounded(input.question, 64) &&
        bounded(input.body, 8000) &&
        validOptions(input.options)
      )
    default:
      return false
  }
}

const bound = new WeakMap<EngineTool['run'], string>()

export function bindTopicTool(tool: EngineTool) {
  bound.set(tool.run, tool.name)
}

export function originalTopicRelayTool(tool: EngineTool) {
  return bound.get(tool.run) === tool.name
}
