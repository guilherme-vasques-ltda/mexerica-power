import { useMutation, useQuery } from '@tanstack/react-query'

import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { catalogKey } from './use-catalog'

import type { BotAccessChoice } from '../../../shared/mexerica/bot-access'

/**
 * The Bots the person confirms before choosing all, for a new account or the one with `id`. Read
 * once each time it is asked: the list never changes under what they are looking at.
 */
export const useBotsToConfirm = (teamId: string, id?: string) =>
  useQuery(
    {
      queryKey: [...catalogKey(teamId), 'bots-to-confirm', id ?? null],
      queryFn: () => api.mexericaBotsToConfirm(teamId, id),
      staleTime: 0,
      gcTime: 0,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
    queryClient,
  )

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
      onError: (err) =>
        toast.apiError(
          t('Could not save connection permissions'),
          err,
          parseAtlasError(err).code === 'connection_policy_changed'
            ? {
                safeDescription: () =>
                  t(
                    'These permissions changed on another screen. Check the current choice and try again.',
                  ),
              }
            : undefined,
        ),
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
