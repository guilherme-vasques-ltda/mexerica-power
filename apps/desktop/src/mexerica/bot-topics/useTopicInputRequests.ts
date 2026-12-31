// A Bot topic's own open questions. The team's pending listing leaves topics out, so without
// this a card inside the topic reads its open question as closed.
import { useQuery } from '@tanstack/react-query'

import { api } from '../../api'
import { openQuestionsUnder } from '../../components/agent/summary/sessionInputRequests'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { INBOX_POLL_MS, useAnsweredOnDevice } from '../../views/inbox/useInbox'

/** The topic's questions, read again whenever the pending listing is; undefined outside a topic. */
export function useTopicInputRequests(
  teamId: string,
  sessionId: string | null,
  topicBot: string | undefined,
) {
  const answered = useAnsweredOnDevice()
  const { data, isError } = useQuery(
    {
      // Under the listing's key: what reloads the listing reloads this too.
      queryKey: [...queryKeys.inbox(teamId), 'topic', sessionId],
      queryFn: () =>
        api.agentGetConversation(sessionId!, teamId, { messages: 'omit', runtimeState: 'omit' }),
      enabled: Boolean(sessionId && topicBot),
      refetchInterval: INBOX_POLL_MS,
      retry: false,
      staleTime: 0,
    },
    queryClient,
  )

  if (!sessionId || !topicBot) return undefined

  return {
    requests: data && !data.readOnly ? openQuestionsUnder(sessionId, [data], [], answered) : [],
    failed: isError,
    loaded: data !== undefined,
  }
}
