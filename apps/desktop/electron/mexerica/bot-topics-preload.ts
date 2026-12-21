import { ipcRenderer } from 'electron'

import type { NewBotTopic, TopicDecisionAnswer } from '../../shared/mexerica/bot-topics'

/** Blank conversations with a Bot (MEP-1539), asked of main, which holds the sign-in. */
export const botTopicsPreloadApi = {
  mexericaListBotTopics: (teamId: string, botSessionId: string) =>
    ipcRenderer.invoke('agent:mexericaListBotTopics', teamId, botSessionId),
  mexericaCreateBotTopic: (teamId: string, botSessionId: string, options?: NewBotTopic) =>
    ipcRenderer.invoke('agent:mexericaCreateBotTopic', teamId, botSessionId, options),
  mexericaAnswerTopicDecision: (
    teamId: string,
    topicSessionId: string,
    requestId: string,
    botSessionId: string,
    answer: TopicDecisionAnswer,
  ) =>
    ipcRenderer.invoke(
      'agent:mexericaAnswerTopicDecision',
      teamId,
      topicSessionId,
      requestId,
      botSessionId,
      answer,
    ),
}
