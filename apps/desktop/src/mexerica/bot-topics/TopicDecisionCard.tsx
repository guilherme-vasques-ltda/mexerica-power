// One topic decision in the Bot's chat (MEP-1539): the usual card, naming the topic it came from.
import { useMemo } from 'react'

import { BotChatQuestion } from '../../components/channels/BotChatQuestions'

import { atRevision } from '../decision-revision'

import { answerTopicDecision, topicAnswerKey } from './topics'

import type { BotTopicDecision } from '../../../shared/mexerica/bot-topics'

function TopicSource({ name }: { name: string }) {
  return (
    <header className="flex min-w-0 items-center text-[12px] leading-4 text-tertiary">
      <span className="truncate font-medium">{name}</span>
    </header>
  )
}

export function TopicDecision({
  teamId,
  bot,
  topicSessionId,
  name,
  decision,
}: {
  teamId: string
  bot: string
  topicSessionId: string
  name: string
  decision: BotTopicDecision
}) {
  const request = useMemo(
    () => ({
      sessionId: topicSessionId,
      title: name,
      inputRequest: { ...decision, askedAt: '', status: 'open' as const },
    }),
    [topicSessionId, name, decision],
  )

  return (
    <BotChatQuestion
      request={request}
      teamId={teamId}
      source={<TopicSource name={name} />}
      answerKey={topicAnswerKey(topicSessionId, decision.id)}
      onAnswer={(answer, requestId) =>
        void answerTopicDecision(
          teamId,
          bot,
          topicSessionId,
          requestId,
          atRevision(answer, decision),
        )
      }
    />
  )
}
