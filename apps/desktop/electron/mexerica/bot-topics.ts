// Blank conversations with a Bot (MEP-1539): main asks the server, which holds who owns what.
import { callJson, teamQuery } from '../agent/http.ts'

import type { NewBotTopic, TopicDecisionAnswer } from '../../shared/mexerica/bot-topics.ts'

export const BOT_TOPICS_TIMEOUT_MS = 12_000
// The server asks the connection for its models before it opens one with a model: that can take
// about 35 s, and giving up sooner would lose the answer and invite a second topic.
export const BOT_TOPIC_WITH_MODEL_TIMEOUT_MS = 50_000

const route = (botSessionId: string) =>
  `/agent/conversations/${encodeURIComponent(botSessionId)}/topics`

export function listBotTopics(teamId: string, botSessionId: string): Promise<unknown> {
  return callJson(
    'GET',
    `${route(botSessionId)}${teamQuery(teamId)}`,
    undefined,
    BOT_TOPICS_TIMEOUT_MS,
  )
}

/** Only what the person chose travels: the connection and model, and the topic's own rule. */
export function createBotTopic(
  teamId: string,
  botSessionId: string,
  options: NewBotTopic = {},
): Promise<unknown> {
  const { model } = options
  const instructions = options.instructions?.trim()

  return callJson(
    'POST',
    route(botSessionId),
    {
      teamId,
      ...(model ? { model: { runtimeId: model.runtimeId, modelId: model.modelId } } : {}),
      ...(instructions ? { instructions } : {}),
    },
    model ? BOT_TOPIC_WITH_MODEL_TIMEOUT_MS : BOT_TOPICS_TIMEOUT_MS,
  )
}

/** Answers a topic's open decision from the Bot's chat: only the answer travels, never context. */
export function answerTopicDecision(
  teamId: string,
  topicSessionId: string,
  requestId: string,
  botSessionId: string,
  answer: TopicDecisionAnswer,
): Promise<unknown> {
  const query = `${teamQuery(teamId)}&botTopicOf=${encodeURIComponent(botSessionId)}`

  return callJson(
    'POST',
    `/agent/conversations/${encodeURIComponent(topicSessionId)}/decisions/${encodeURIComponent(requestId)}/answer${query}`,
    {
      ...(answer.choices ? { choices: answer.choices } : {}),
      ...(answer.text !== undefined ? { text: answer.text } : {}),
      ...(answer.questions ? { questions: answer.questions } : {}),
      ...(answer.revision !== undefined ? { revision: answer.revision } : {}),
    },
    BOT_TOPICS_TIMEOUT_MS,
  )
}

export const botTopicsChannels = {
  'agent:mexericaListBotTopics': (_e: unknown, teamId: string, botSessionId: string) =>
    listBotTopics(teamId, botSessionId),
  'agent:mexericaCreateBotTopic': (
    _e: unknown,
    teamId: string,
    botSessionId: string,
    options?: NewBotTopic,
  ) => createBotTopic(teamId, botSessionId, options),
  'agent:mexericaAnswerTopicDecision': (
    _e: unknown,
    teamId: string,
    topicSessionId: string,
    requestId: string,
    botSessionId: string,
    answer: TopicDecisionAnswer,
  ) => answerTopicDecision(teamId, topicSessionId, requestId, botSessionId, answer),
}
