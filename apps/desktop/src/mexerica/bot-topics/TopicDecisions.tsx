// A Bot's topics ask in its own chat (MEP-1539): each open decision a topic waits on a person for
// shows as the usual card, naming the topic it came from. Answering sends only the answer, to the
// topic's session with the Bot named, and neither opens the topic nor changes what is selected.
import { useMemo } from 'react'

import { useAnsweredOnDevice } from '../../views/inbox/useInbox'

import { TopicDecision } from './TopicDecisionCard'
import { topicAnswerKey, topicTitle, useBotTopics } from './topics'

import type { TimelineRow } from '../../components/channels/ChannelMessages'

export const TOPIC_DECISIONS_POLL_MS = 30_000

// Below everything said so far, in the order the topics and their questions are listed.
const LAST_AT = Number.MAX_SAFE_INTEGER - 10_000

/** The open decisions of the Bot's topics, as lines at the end of its chat; none for any other chat. */
export function useTopicDecisionRows(teamId: string, bot: string | undefined): TimelineRow[] {
  const { topics } = useBotTopics(teamId, bot, TOPIC_DECISIONS_POLL_MS)
  const answered = useAnsweredOnDevice()
  // `answered` is one map changed in place: which of these it holds is what changes.
  const hiddenKeys = topics
    .flatMap((topic) =>
      (topic.decisions ?? []).map((decision) => topicAnswerKey(topic.sessionId, decision.id)),
    )
    .filter((key) => answered.has(key))
    .join('\n')

  return useMemo(() => {
    if (!bot) return []
    const hidden = new Set(hiddenKeys.split('\n'))

    return topics
      .flatMap((topic, index) =>
        (topic.decisions ?? []).map((decision) => ({
          topic,
          name: topicTitle(topic, index),
          decision,
        })),
      )
      .filter(({ topic, decision }) => !hidden.has(topicAnswerKey(topic.sessionId, decision.id)))
      .map(({ topic, name, decision }, order) => ({
        at: LAST_AT + order,
        key: `topic-question-${topic.sessionId}:${decision.id}`,
        node: (
          // Inset past the faces on both sides, so the card lines up with the bubbles.
          <div className="px-[2.375rem]" data-open-question data-topic-question={topic.sessionId}>
            <TopicDecision
              teamId={teamId}
              bot={bot}
              topicSessionId={topic.sessionId}
              name={name}
              decision={decision}
            />
          </div>
        ),
      }))
  }, [teamId, bot, topics, hiddenKeys])
}
