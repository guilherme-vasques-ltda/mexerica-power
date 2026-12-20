// The deliverables the composer's @ menu offers in a conversation inside a project (MEP-1308):
// the project's own list as the person reads it, only while the server reads a citation with the
// citer's access. Outside a project, or on an older server, there is none.
import { useQuery } from '@tanstack/react-query'

import { agentSessionsQuery } from '../../../components/sidebar/agentSessions'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { queryClient } from '../../../lib/query/client'
import { conversationProjectId } from '../../projects/sidebar'

import { deliverableMentionsEnabled } from './client'
import { deliverableKeys, deliverablesListQuery } from './queries'

import type { MentionDeliverable } from './mention'

const NONE: MentionDeliverable[] = []

export function useMentionDeliverables(
  teamId: string | undefined,
  sessionId: string | undefined,
): MentionDeliverable[] {
  const userId = useCurrentUser()?.id ?? ''
  const ready = Boolean(teamId && userId && sessionId)
  const team = teamId ?? ''
  const on = useQuery(
    {
      queryKey: [...deliverableKeys.all(team, userId), 'mentions-capability'],
      queryFn: () => deliverableMentionsEnabled(team),
      staleTime: 300_000,
      retry: false,
      enabled: ready,
    },
    queryClient,
  )
  const chats = useQuery(
    { ...agentSessionsQuery(team), enabled: ready && on.data === true },
    queryClient,
  )
  const row = chats.data?.find((chat) => chat.sessionId === sessionId)
  const projectId = row ? conversationProjectId(row) : undefined
  const list = useQuery(
    {
      ...deliverablesListQuery(team, userId, projectId ?? ''),
      refetchInterval: false,
      staleTime: 30_000,
      retry: false,
      enabled: ready && on.data === true && Boolean(projectId),
    },
    queryClient,
  )

  return projectId ? (list.data ?? NONE) : NONE
}
