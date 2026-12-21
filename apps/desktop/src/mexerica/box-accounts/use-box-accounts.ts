import { useMutation, useQuery } from '@tanstack/react-query'

import { parseAtlasError } from '../../api/errors'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { withStepUp } from '../../lib/stepUp'

import { boxAccountErrorText } from './copy'

import type { BoxAccountBind, BoxAccountChange } from '../../../shared/mexerica/box-accounts'

export const boxAccountsKey = (teamId: string) =>
  [...queryKeys.team(teamId), 'box-accounts'] as const

/** Connecting, changing and removing an account may ask for a fresh code first, then run again. */
export const boxAccountWrites = withStepUp({
  bind: (teamId: string, bind: BoxAccountBind) => window.api.mexericaBoxAccountBind(teamId, bind),
  change: (teamId: string, id: string, change: BoxAccountChange) =>
    window.api.mexericaBoxAccountChange(teamId, id, change),
  remove: (teamId: string, id: string) => window.api.mexericaBoxAccountRemove(teamId, id),
})

const refresh = (teamId: string) =>
  queryClient.invalidateQueries({ queryKey: boxAccountsKey(teamId) })

function failed(title: string) {
  return (err: unknown) => {
    const text = boxAccountErrorText(parseAtlasError(err).code)

    if (text) toast.error(title, text)
    else toast.apiError(title, err)
  }
}

/** The team's computer accounts; null on a server from before them, which hides the card. */
export function useBoxAccounts(teamId: string) {
  return useQuery(
    {
      queryKey: boxAccountsKey(teamId),
      queryFn: () => window.api.mexericaBoxAccountsList(teamId),
      enabled: teamId !== '',
      staleTime: 60 * 1000,
    },
    queryClient,
  )
}

export function useBindBoxAccount(teamId: string) {
  return useMutation(
    {
      mutationFn: (bind: BoxAccountBind) => boxAccountWrites.bind(teamId, bind),
      onSuccess: (account) => toast.success(t('{name} connected', { name: account.label })),
      onError: failed(t('Could not connect the account')),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

export function useChangeBoxAccount(teamId: string) {
  return useMutation(
    {
      mutationFn: ({ id, change }: { id: string; change: BoxAccountChange }) =>
        boxAccountWrites.change(teamId, id, change),
      onError: failed(t('Could not save')),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

export function useRemoveBoxAccount(teamId: string) {
  return useMutation(
    {
      mutationFn: (account: { id: string; label: string }) =>
        boxAccountWrites.remove(teamId, account.id),
      onSuccess: (_done, account) => toast.success(t('{name} removed', { name: account.label })),
      onError: failed(t('Could not remove')),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}
