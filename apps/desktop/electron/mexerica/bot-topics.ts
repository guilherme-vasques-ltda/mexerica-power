// Blank conversations with a Bot (MEP-1539): main asks the server, which holds who owns what.
import { callJson, teamQuery } from '../agent/http.ts'

import type { TopicDecisionAnswer } from '../../shared/mexerica/bot-topics.ts'

export const BOT_TOPICS_TIMEOUT_MS = 12_000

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

export function createBotTopic(teamId: string, botSessionId: string): Promise<unknown> {
  return callJson('POST', route(botSessionId), { teamId }, BOT_TOPICS_TIMEOUT_MS)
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
    },
    BOT_TOPICS_TIMEOUT_MS,
  )
}

export const botTopicsChannels = {
  'agent:mexericaListBotTopics': (_e: unknown, teamId: string, botSessionId: string) =>
    listBotTopics(teamId, botSessionId),
  'agent:mexericaCreateBotTopic': (_e: unknown, teamId: string, botSessionId: string) =>
    createBotTopic(teamId, botSessionId),
  'agent:mexericaAnswerTopicDecision': (
    _e: unknown,
    teamId: string,
    topicSessionId: string,
    requestId: string,
    botSessionId: string,
    answer: TopicDecisionAnswer,
  ) => answerTopicDecision(teamId, topicSessionId, requestId, botSessionId, answer),
}
