// Blank conversations with a Bot (MEP-1539): what app and server say to each other.
// GET /agent/conversations/:botSessionId/topics?teamId= lists the owner's own topics of the Bot;
// a 200 with this shape is how the app learns the server offers them. POST on the same path
// with { teamId } opens a new, empty one. A topic is a normal conversation whose detail
// carries `botTopicOf`: the Bot's session. It never shows in the global list.
// A listed topic may carry `decisions`: the questions it waits on a person for, shown in the
// Bot's own chat and answered on the topic's session with `botTopicOf` naming the Bot.
// `capabilities` says what else the POST takes: `model` ({ runtimeId, modelId }, the real
// connection and one of its models) and `instructions` (a rule for that topic alone). A model
// the connection does not offer is refused with 409 `model_unavailable`, and nothing is opened.
// `repick_model` says a topic that has not started takes another connection and model, on PATCH
// .../topics/:topicId with { teamId, model }, and that the POST takes `from`, another topic of the
// Bot whose model the new one starts on. Without it the app asks for the model before opening.
// `native_model` says the server proved the built-in AI can run this Bot's topics, on the one
// connection named by the root `nativeRuntimeId`; without both, none of its models is offered.
// `quote_results` offers a read-only review of selected result posts from the owner's main chat.
import { oneOf, record, strings, text } from './json-shape.ts'

export const TOPIC_DECISION_CATEGORIES = ['preference', 'approval', 'risk_tradeoff'] as const

export type BotTopicDecision = {
  id: string
  category: (typeof TOPIC_DECISION_CATEGORIES)[number]
  question: string
  options?: string[]
  multiSelect?: boolean
  questions?: { question: string; options?: string[]; multiSelect?: boolean }[]
  /** Sent back with an answer, so a question changed meanwhile refuses it; absent from an older server. */
  revision?: number
}
export type BotTopic = { sessionId: string; title: string; decisions?: BotTopicDecision[] }
const TOPIC_CAPABILITIES = [
  'model',
  'instructions',
  'native_model',
  'repick_model',
  'quote_results',
] as const

export type BotTopicCapability = (typeof TOPIC_CAPABILITIES)[number]
export type BotTopics = {
  topics: BotTopic[]
  capabilities: BotTopicCapability[]
  /** The built-in AI's connection proven to run this Bot's topics; set only with `native_model`. */
  nativeRuntimeId?: string
}
export type TopicModel = { runtimeId: string; modelId: string }
export type NewBotTopic = { model?: TopicModel; from?: string; instructions?: string }
export type BotTopicResult = { messageId: string; title: string; text: string }

export const TOPIC_RESULT_ID = /^topic-note-[a-f0-9]{64}$/u

export const TOPIC_MODEL_UNAVAILABLE = 'model_unavailable'

/** The same JSON as any decision's answer. */
export type TopicDecisionAnswer = {
  choices?: string[]
  text?: string
  questions?: { choices?: string[]; text?: string }[]
  revision?: number
}

const filled = (value: unknown): value is string => text(value) && value.trim() !== ''

function choicesOf(item: Record<string, unknown>) {
  const options = item.options === undefined ? undefined : strings(item.options)

  if (options === null || (item.multiSelect !== undefined && typeof item.multiSelect !== 'boolean'))
    return null

  return {
    ...(options ? { options } : {}),
    ...(item.multiSelect !== undefined ? { multiSelect: item.multiSelect as boolean } : {}),
  }
}

function subQuestionOf(value: unknown) {
  const item = record(value)
  const choices = item && choicesOf(item)

  return item && choices && filled(item.question) ? { question: item.question, ...choices } : null
}

// Only a person's decision travels: a tool approval or any other kind is never answered here.
function decisionOf(value: unknown): BotTopicDecision | null {
  const item = record(value)
  const choices = item && choicesOf(item)

  if (!item || !choices || !filled(item.id) || !filled(item.question)) return null
  if (!oneOf(item.category, TOPIC_DECISION_CATEGORIES)) return null
  let questions: BotTopicDecision['questions']

  if (item.questions !== undefined) {
    if (!Array.isArray(item.questions)) return null
    const parsed = item.questions.map(subQuestionOf)

    if (parsed.some((question) => question === null)) return null
    questions = parsed as NonNullable<BotTopicDecision['questions']>
  }

  return {
    id: item.id,
    category: item.category,
    question: item.question,
    ...choices,
    ...(questions ? { questions } : {}),
    ...(Number.isSafeInteger(item.revision) ? { revision: item.revision as number } : {}),
  }
}

function decisionsOf(value: unknown): BotTopicDecision[] {
  if (!Array.isArray(value)) return []
  const byId = new Map<string, BotTopicDecision>()

  for (const decision of value.map(decisionOf))
    if (decision && !byId.has(decision.id)) byId.set(decision.id, decision)

  return [...byId.values()]
}

function topicOf(value: unknown): BotTopic | null {
  const item = record(value)

  if (!item || !filled(item.sessionId) || !text(item.title)) return null
  const decisions = decisionsOf(item.decisions)

  return {
    sessionId: item.sessionId,
    title: item.title,
    ...(decisions.length > 0 ? { decisions } : {}),
  }
}

/** The list, or null when the answer is not the agreed shape (an older or foreign server). */
export function parseBotTopics(value: unknown): BotTopics | null {
  const body = record(value)

  if (!body || !Array.isArray(body.topics)) return null
  const topics = body.topics.map(topicOf)
  // A name this app does not know, or not a name at all, is skipped; the known ones still count.
  const offered: unknown[] = Array.isArray(body.capabilities) ? body.capabilities : []
  const named =
    text(body.nativeRuntimeId) && body.nativeRuntimeId.trim() ? body.nativeRuntimeId : null
  // The built-in AI counts only with both the capability and the exact connection it was proven on.
  const capabilities = TOPIC_CAPABILITIES.filter(
    (name) => offered.includes(name) && (name !== 'native_model' || named !== null),
  )

  if (!topics.every((topic) => topic !== null)) return null

  return named && capabilities.includes('native_model')
    ? { topics: topics as BotTopic[], capabilities, nativeRuntimeId: named }
    : { topics: topics as BotTopic[], capabilities }
}

/** The topic the server just opened, or null when the answer is not the agreed shape. */
export function parseCreatedBotTopic(value: unknown): BotTopic | null {
  return topicOf(value)
}

export function parseBotTopicResults(value: unknown, requested: readonly string[]) {
  const rows = record(value)?.results

  if (!Array.isArray(rows)) return null
  const remaining = new Set(requested)
  const results: BotTopicResult[] = []

  for (const row of rows) {
    const item = record(row)

    if (
      !item ||
      !text(item.messageId) ||
      !remaining.delete(item.messageId) ||
      !text(item.title) ||
      !filled(item.text)
    )
      return null
    results.push({ messageId: item.messageId, title: item.title, text: item.text })
  }

  return results
}

/** Where a conversation's detail says which Bot it is a topic of, if any. */
export function botTopicOf(detail: unknown): string | undefined {
  const value = record(detail)?.botTopicOf

  return text(value) && value.trim() ? value : undefined
}

export type BotTopicsWindowApi = {
  mexericaListBotTopics(teamId: string, botSessionId: string): Promise<unknown>
  mexericaReadTopicResults(
    teamId: string,
    botSessionId: string,
    channelId: string,
    messageIds: readonly string[],
  ): Promise<unknown>
  mexericaCreateBotTopic(
    teamId: string,
    botSessionId: string,
    options?: NewBotTopic,
  ): Promise<unknown>
  mexericaSetBotTopicModel(
    teamId: string,
    botSessionId: string,
    topicSessionId: string,
    model: TopicModel,
  ): Promise<unknown>
  mexericaAnswerTopicDecision(
    teamId: string,
    topicSessionId: string,
    requestId: string,
    botSessionId: string,
    answer: TopicDecisionAnswer,
  ): Promise<unknown>
}
