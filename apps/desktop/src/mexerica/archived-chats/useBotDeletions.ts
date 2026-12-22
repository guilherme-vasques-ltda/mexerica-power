import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'

import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { useStorageCapabilities } from '../files/use-bot-files'

const RUNNING_MS = 5_000
const WAITING_MS = 30_000

const deletionsKey = (teamId: string, userId: string) =>
  [...queryKeys.team(teamId), 'mexerica-bot-deletions', userId] as const

/** The person's Bot deletions in this team, read again while one is still going. */
export function useBotDeletions(teamId: string, userId: string) {
  const enabled = useStorageCapabilities().botDeletion === true
  const { data: deletions = [] } = useQuery(
    {
      queryKey: deletionsKey(teamId, userId),
      queryFn: () => window.api.mexericaBotDeletion(teamId, { kind: 'list' }),
      enabled,
      refetchInterval: ({ state }) => {
        const running = state.data?.filter((deletion) => deletion.state === 'running') ?? []

        if (running.length === 0) return false

        return running.some((deletion) => !deletion.waiting) ? RUNNING_MS : WAITING_MS
      },
    },
    queryClient,
  )
  const finished = deletions.filter(({ state }) => state === 'done').length

  useEffect(() => {
    if (finished > 0)
      void queryClient.invalidateQueries({
        predicate: ({ queryKey }) => queryKey[2] === 'mexerica-storage-quota',
      })
  }, [finished])

  return { enabled, deletions }
}

export function useBotDeletionPreview(teamId: string, sessionId: string) {
  return useQuery(
    {
      queryKey: [...queryKeys.team(teamId), 'mexerica-bot-deletion-preview', sessionId] as const,
      queryFn: () => window.api.mexericaBotDeletion(teamId, { kind: 'preview', sessionId }),
      staleTime: 0,
      gcTime: 0,
      refetchOnWindowFocus: false,
    },
    queryClient,
  )
}

/** The person's yes. An answer lost on the way is safe to ask for again: a Bot is deleted once. */
export function useConfirmBotDeletion(teamId: string, userId: string, sessionId: string) {
  return useMutation(
    {
      mutationFn: (name: string) =>
        window.api.mexericaBotDeletion(teamId, { kind: 'confirm', sessionId, name }),
      onSettled: () =>
        Promise.all([
          queryClient.invalidateQueries({ queryKey: deletionsKey(teamId, userId) }),
          queryClient.invalidateQueries({ queryKey: queryKeys.archivedChats(teamId, userId) }),
        ]),
    },
    queryClient,
  )
}
