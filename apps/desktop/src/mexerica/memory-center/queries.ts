// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '../../api'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'

import type { CenterCommand, CenterResult } from './contract'

export type Owner = { teamId: string; userId: string }
type Read = Extract<
  CenterCommand,
  {
    op:
      | 'settings'
      | 'reviews'
      | 'targets'
      | 'entries'
      | 'history'
      | 'personalMessageTask'
      | 'personalMessageDraft'
  }
>
type Write = Exclude<CenterCommand, Read>

export const centerTeamKey = (teamId: string) =>
  [...queryKeys.team(teamId), 'memory-center'] as const

export function centerKey({ teamId, userId }: Owner) {
  return [...centerTeamKey(teamId), userId] as const
}

export function useCenterRead<C extends Read>(owner: Owner, cmd: C, enabled = true) {
  return useQuery({
    queryKey: [...centerKey(owner), cmd],
    queryFn: (): Promise<CenterResult<C>> => window.api.memoryCenter(owner.teamId, cmd),
    enabled,
    networkMode: 'always',
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchInterval: cmd.op === 'history' && cmd.scope === 'personal' ? 10_000 : false,
  })
}

export function useCenterWrite<C extends Write>(owner: Owner) {
  const client = useQueryClient()

  return useMutation({
    mutationFn: (cmd: C): Promise<CenterResult<C>> => window.api.memoryCenter(owner.teamId, cmd),
    // A disconnected renderer must never queue a write for a later sign-in.
    networkMode: 'always',
    gcTime: 0,
    retry: false,
    onError: () =>
      toast.error(t('Change not saved. Check access and the latest version before trying again.')),
    onSettled: async (_result, _error, cmd) => {
      if (cmd.op === 'manage' || cmd.op === 'decide' || cmd.op === 'batch') {
        const scope = cmd.op === 'manage' ? cmd.scope : 'personal'

        await client.invalidateQueries({ queryKey: queryKeys.memoryScope(owner.teamId, scope) })
      }
      const key = centerKey(owner)

      if (cmd.op === 'reviewConsultation') {
        await client.invalidateQueries({
          queryKey: [...key, { op: 'history', scope: 'personal', id: cmd.id }],
        })

        return
      }
      await client.invalidateQueries({
        queryKey: key,
        predicate:
          cmd.op === 'configure'
            ? ({ queryKey }) => {
                const read = queryKey[key.length] as Read | undefined

                return (
                  read?.op === 'settings' ||
                  read?.op === 'history' ||
                  read?.op === 'personalMessageTask'
                )
              }
            : undefined,
      })
    },
  })
}

export function useInstructionPolicy(teamId?: string) {
  const userId = useCurrentUser()?.id
  const queryKey = ['context-policy', teamId, userId] as const
  const { data, isError } = useQuery({
    queryKey,
    queryFn: () => api.atlasContextPolicy(teamId!),
    enabled: Boolean(teamId),
  })

  return { queryKey, data, isError }
}
