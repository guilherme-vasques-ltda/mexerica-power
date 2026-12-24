import { useMutation, useQuery } from '@tanstack/react-query'

import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { catalogKey } from './use-catalog'

import type { BotAccessChoice } from './bot-access'

/** Which Bots use one account. The Bots' own permissions are read again after each change. */
export function useBotAccess(teamId: string, id: string) {
  const queryKey = [...catalogKey(teamId), 'bot-access', id]
  const query = useQuery(
    { queryKey, queryFn: () => api.mexericaBotAccess(teamId, id) },
    queryClient,
  )
  const save = useMutation(
    {
      mutationFn: ({ choice, revision }: { choice: BotAccessChoice; revision: number }) =>
        api.mexericaWriteBotAccess(teamId, id, choice, revision),
      onSuccess: (view) => queryClient.setQueryData(queryKey, view),
      onError: (err) => toast.apiError(t('Could not save connection permissions'), err),
      onSettled: () =>
        Promise.all([
          queryClient.invalidateQueries({ queryKey }),
          queryClient.invalidateQueries({
            queryKey: [...queryKeys.team(teamId), 'connection-policies'],
          }),
        ]),
    },
    queryClient,
  )

  return { query, save }
}
