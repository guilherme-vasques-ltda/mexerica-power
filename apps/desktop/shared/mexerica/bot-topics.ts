// Blank conversations with a Bot (MEP-1539): what app and server say to each other.
// GET /agent/conversations/:botSessionId/topics?teamId= lists the owner's own topics of the Bot;
// a 200 with this shape is how the app learns the server offers them. POST on the same path
// with { teamId } opens a new, empty one. A topic is a normal conversation whose detail
// carries `botTopicOf`: the Bot's session. It never shows in the global list.
// A listed topic may carry `decisions`: the questions it waits on a person for, shown in the
// Bot's own chat and answered on the topic's session with `botTopicOf` naming the Bot.
import { oneOf, record, strings, text } from './json-shape.ts'

export const TOPIC_DECISION_CATEGORIES = ['preference', 'approval', 'risk_tradeoff'] as const

export type BotTopicDecision = {
  id: string
  category: (typeof TOPIC_DECISION_CATEGORIES)[number]
  question: string
  options?: string[]
  multiSelect?: boolean
  questions?: { question: string; options?: string[]; multiSelect?: boolean }[]
}
export type BotTopic = { sessionId: string; title: string; decisions?: BotTopicDecision[] }
export type BotTopics = { topics: BotTopic[] }

/** The same JSON as any decision's answer. */
export type TopicDecisionAnswer = {
  choices?: string[]
  text?: string
  questions?: { choices?: string[]; text?: string }[]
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

  return topics.every((topic) => topic !== null) ? { topics: topics as BotTopic[] } : null
}

/** The topic the server just opened, or null when the answer is not the agreed shape. */
export function parseCreatedBotTopic(value: unknown): BotTopic | null {
  return topicOf(value)
}

/** Where a conversation's detail says which Bot it is a topic of, if any. */
export function botTopicOf(detail: unknown): string | undefined {
  const value = record(detail)?.botTopicOf

  return text(value) && value.trim() ? value : undefined
}

export type BotTopicsWindowApi = {
  mexericaListBotTopics(teamId: string, botSessionId: string): Promise<unknown>
  mexericaCreateBotTopic(teamId: string, botSessionId: string): Promise<unknown>
  mexericaAnswerTopicDecision(
    teamId: string,
    topicSessionId: string,
    requestId: string,
    botSessionId: string,
    answer: TopicDecisionAnswer,
  ): Promise<unknown>
}
