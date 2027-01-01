import { skipToken, useMutation, useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

/** Whether this team's server keeps answers: an older one, or the switch off, says no. */
export function useSavedAnswersOffered(teamId: string | undefined) {
  const userId = useCurrentUser()?.id ?? ''

  return useQuery(
    {
      queryKey: queryKeys.savedAnswersOffered(teamId ?? '', userId),
      queryFn: () => window.api.mexericaSavedAnswersOffered(teamId ?? ''),
      enabled: Boolean(teamId && userId),
      staleTime: 300_000,
    },
    queryClient,
  )
}

export const savedAnswerListQuery = (teamId: string, userId: string) => ({
  queryKey: queryKeys.savedAnswerList(teamId, userId),
  queryFn: () => window.api.mexericaSavedAnswers(teamId),
})

export function useSavedAnswerList(teamId: string, enabled: boolean) {
  const userId = useCurrentUser()?.id ?? ''

  return useQuery(
    { ...savedAnswerListQuery(teamId, userId), enabled: enabled && Boolean(userId), staleTime: 0 },
    queryClient,
  )
}

export function useKeepableQuestion(
  teamId: string,
  requestId: string,
  answer: string,
  enabled: boolean,
) {
  const userId = useCurrentUser()?.id ?? ''

  return useQuery(
    {
      queryKey: queryKeys.savedAnswerQuestion(teamId, userId, requestId, answer),
      queryFn: () => window.api.mexericaKeepableQuestion(teamId, requestId),
      enabled: enabled && Boolean(userId),
      staleTime: 30_000,
    },
    queryClient,
  )
}

/** A value only this window holds, so a card drawn again still shows it. */
export function useHeld<T>(queryKey: readonly unknown[]) {
  const held = useQuery<T | null>(
    { queryKey, queryFn: skipToken, gcTime: Infinity, staleTime: Infinity },
    queryClient,
  )

  return [
    held.data ?? null,
    (value: T | null) => queryClient.setQueryData(queryKey, value),
  ] as const
}

/** Every write reads the lists and questions again, whether or not it went through. */
export function useSavedAnswerWrite<I, O>(teamId: string, write: (input: I) => Promise<O>) {
  const userId = useCurrentUser()?.id ?? ''

  return useMutation(
    {
      mutationFn: write,
      onSettled: () =>
        queryClient.invalidateQueries({ queryKey: queryKeys.savedAnswers(teamId, userId) }),
    },
    queryClient,
  )
}
