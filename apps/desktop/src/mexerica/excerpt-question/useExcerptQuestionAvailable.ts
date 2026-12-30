import { useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryKeys } from '../../lib/query/keys'

import type { DirectExcerptQuestionScope } from '../../../shared/mexerica/chat-summary'

const DIRECT_REFRESH_MS = 10_000

export function useExcerptQuestionAvailable(enabled: boolean) {
  const userId = useCurrentUser()?.id

  return (
    useQuery({
      queryKey: queryKeys.excerptQuestionAvailable(userId),
      queryFn: async () => (await window.api.mexericaExcerptQuestionAvailable?.()) ?? false,
      enabled: enabled && Boolean(userId),
      retry: false,
      staleTime: Infinity,
    }).data === true
  )
}

export function useDirectExcerptQuestion(
  scope: DirectExcerptQuestionScope | undefined,
  userId: string,
  watching: boolean,
) {
  return useQuery({
    queryKey: queryKeys.directExcerptQuestionAvailable(
      scope?.teamId ?? '',
      userId,
      scope?.sessionId ?? '',
      scope?.directBotId ?? '',
    ),
    queryFn: async () => (scope ? window.api.mexericaExcerptQuestionAvailable(scope) : false),
    enabled: Boolean(scope),
    retry: false,
    staleTime: 0,
    refetchInterval: scope && watching ? DIRECT_REFRESH_MS : false,
  })
}
