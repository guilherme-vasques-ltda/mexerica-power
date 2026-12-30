import { useQuery } from '@tanstack/react-query'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryKeys } from '../../lib/query/keys'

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
