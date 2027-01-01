// A shared project's conversation, read again while an answer is on its way and, more slowly, for
// what colleagues write.
import { useQuery } from '@tanstack/react-query'

import { parseTalk } from '../../../shared/mexerica/project-talk'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { request } from '../projects/client'
import { projectKeys } from '../projects/queries'

import type { TalkSend } from '../../../shared/mexerica/project-talk'

const ANSWERING_MS = 2500
const QUIET_MS = 8000

const talkKey = (teamId: string, userId: string, projectId: string) =>
  [...projectKeys.all(teamId, userId), 'talk', projectId] as const

export function useTalk(teamId: string, projectId: string) {
  const userId = useCurrentUser()?.id ?? ''
  const talk = useQuery(
    {
      queryKey: talkKey(teamId, userId, projectId),
      queryFn: async () => parseTalk(await request(teamId, { kind: 'projectTalk', projectId })),
      enabled: Boolean(userId),
      refetchInterval: (query) =>
        query.state.data?.runs.some((run) => run.state === 'running') ? ANSWERING_MS : QUIET_MS,
    },
    queryClient,
  )
  const send = async (message: TalkSend) => {
    await request(teamId, { kind: 'askProjectTalk', projectId, ...message })
    await queryClient.invalidateQueries({ queryKey: talkKey(teamId, userId, projectId) })
  }

  return { talk: talk.data, failed: talk.isError, retry: () => void talk.refetch(), send }
}
