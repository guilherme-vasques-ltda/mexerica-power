// Blank conversations with a Bot (MEP-1539): main asks the server, which holds who owns what.
import { callJson, teamQuery } from '../agent/http.ts'

import type {
  NewBotTopic,
  TopicDecisionAnswer,
  TopicModel,
} from '../../shared/mexerica/bot-topics.ts'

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

export function readTopicResults(
  teamId: string,
  botSessionId: string,
  channelId: string,
  messageIds: readonly string[],
): Promise<unknown> {
  return callJson(
    'POST',
    `${route(botSessionId)}/results`,
    { teamId, channelId, messageIds },
    BOT_TOPICS_TIMEOUT_MS,
  )
}

/**
 * Only what the person chose travels: the connection and model, the topic it starts like, and the
 * topic's own rule.
 */
export function createBotTopic(
  teamId: string,
  botSessionId: string,
  options: NewBotTopic = {},
): Promise<unknown> {
  const { model, from } = options
  const instructions = options.instructions?.trim()

  return callJson(
    'POST',
    route(botSessionId),
    {
      teamId,
      ...(model ? { model: { runtimeId: model.runtimeId, modelId: model.modelId } } : {}),
      ...(from ? { from } : {}),
      ...(instructions ? { instructions } : {}),
    },
    model || from ? BOT_TOPIC_WITH_MODEL_TIMEOUT_MS : BOT_TOPICS_TIMEOUT_MS,
  )
}

/** Moves a topic that has not started to another connection and model. */
export function setBotTopicModel(
  teamId: string,
  botSessionId: string,
  topicSessionId: string,
  model: TopicModel,
): Promise<unknown> {
  return callJson(
    'PATCH',
    `${route(botSessionId)}/${encodeURIComponent(topicSessionId)}`,
    { teamId, model: { runtimeId: model.runtimeId, modelId: model.modelId } },
    BOT_TOPIC_WITH_MODEL_TIMEOUT_MS,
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
  'agent:mexericaReadTopicResults': (
    _e: unknown,
    teamId: string,
    botSessionId: string,
    channelId: string,
    messageIds: readonly string[],
  ) => readTopicResults(teamId, botSessionId, channelId, messageIds),
  'agent:mexericaCreateBotTopic': (
    _e: unknown,
    teamId: string,
    botSessionId: string,
    options?: NewBotTopic,
  ) => createBotTopic(teamId, botSessionId, options),
  'agent:mexericaSetBotTopicModel': (
    _e: unknown,
    teamId: string,
    botSessionId: string,
    topicSessionId: string,
    model: TopicModel,
  ) => setBotTopicModel(teamId, botSessionId, topicSessionId, model),
  'agent:mexericaAnswerTopicDecision': (
    _e: unknown,
    teamId: string,
    topicSessionId: string,
    requestId: string,
    botSessionId: string,
    answer: TopicDecisionAnswer,
  ) => answerTopicDecision(teamId, topicSessionId, requestId, botSessionId, answer),
}
