import { useMutation, useQuery } from '@tanstack/react-query'

import { linearError } from '../../../shared/mexerica/linear'
import { api } from '../../api'
import { atlasError, parseAtlasError } from '../../api/errors'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { localizedServerError } from '../serverErrors'
import { connectionRenameRefusal } from '../use-connection-names'

import { linearErrorText } from './copy'

import type { LinearAccountView, LinearStatus, LinearVerb } from '../../../shared/mexerica/linear'

export const linearKey = (teamId: string) => [...queryKeys.team(teamId), 'linear'] as const

const namesKey = (teamId: string) => [...queryKeys.team(teamId), 'connection-names'] as const

export function refreshLinear(teamId: string) {
  void queryClient.invalidateQueries({ queryKey: linearKey(teamId) })
  void queryClient.invalidateQueries({ queryKey: namesKey(teamId) })
  void queryClient.invalidateQueries({ queryKey: ['catalog-personal-credentials'] })
}

export function replaceLinearAccount(teamId: string, account: LinearAccountView) {
  queryClient.setQueryData<LinearStatus | null>(linearKey(teamId), (status) =>
    status
      ? {
          ...status,
          accounts: [...status.accounts.filter((each) => each.id !== account.id), account],
        }
      : status,
  )
}

export function renameLinearAccountInCache(teamId: string, accountId: string, name: string) {
  queryClient.setQueryData<LinearStatus | null>(linearKey(teamId), (status) =>
    status
      ? {
          ...status,
          accounts: status.accounts.map((each) =>
            each.id === accountId ? { ...each, name } : each,
          ),
        }
      : status,
  )
}

/** The person's Linear accounts; null on a server from before the Linear page. */
export function useLinear(teamId: string, enabled = true) {
  return useQuery(
    {
      queryKey: linearKey(teamId),
      queryFn: () => window.api.mexericaLinearList(teamId),
      enabled: enabled && teamId !== '',
      staleTime: 60 * 1000,
    },
    queryClient,
  )
}

export function linearFailed(title: string, err: unknown) {
  const reason = linearError(parseAtlasError(err).code)

  toast.error(title, linearErrorText(reason))
}

/**
 * A refused rename with its reason in the app's language, for the name field to say. What the error
 * message already has words for, and a failure nobody answered, come back as they were.
 */
export function linearRenameRefusal(err: unknown): unknown {
  const refusal = connectionRenameRefusal(err)
  const { code, message } = parseAtlasError(refusal)

  if (refusal !== err || code === undefined || localizedServerError(code, message) !== message) {
    return refusal
  }
  const reason = code === 'connection_not_found' ? 'not_found' : linearError(code)

  return atlasError({ code, message: linearErrorText(reason) })
}

/** Sends a pasted key; the server checks it before the account appears. */
export function useConnectLinearKey(teamId: string) {
  return useMutation(
    {
      mutationFn: (key: string) => window.api.mexericaLinearConnectKey(teamId, key),
      onSuccess: (account) => replaceLinearAccount(teamId, account),
      onError: (err) => linearFailed(t('Could not connect Linear'), err),
      onSettled: () => refreshLinear(teamId),
    },
    queryClient,
  )
}

function updateAccountInCache(teamId: string, account: LinearAccountView) {
  replaceLinearAccount(teamId, account)
}

export function useSetLinearBot(teamId: string) {
  return useMutation(
    {
      mutationFn: (input: { accountId: string; botId: string; verbs: LinearVerb[] }) =>
        window.api.mexericaLinearSetBot(teamId, input.accountId, input.botId, input.verbs),
      onSuccess: (account) => updateAccountInCache(teamId, account),
      onError: (err) => linearFailed(t('Could not change the Bot access'), err),
      onSettled: () => refreshLinear(teamId),
    },
    queryClient,
  )
}

export function useSetLinearNewBots(teamId: string) {
  return useMutation(
    {
      mutationFn: (input: { accountId: string; verbs: LinearVerb[] }) =>
        window.api.mexericaLinearSetNewBots(teamId, input.accountId, input.verbs),
      onSuccess: (account) => updateAccountInCache(teamId, account),
      onError: (err) => linearFailed(t('Could not save'), err),
      onSettled: () => refreshLinear(teamId),
    },
    queryClient,
  )
}

export function useDisconnectLinearAccount(teamId: string) {
  return useMutation(
    {
      mutationFn: async (account: LinearAccountView) => {
        if (account.source === 'key') {
          await window.api.mexericaLinearDisconnectKey(teamId, account.id.slice('key:'.length))

          return
        }
        if (account.source === 'oauth') {
          await api.atlasDeletePersonalCredential(
            'linear',
            undefined,
            account.id.slice('oauth:'.length),
          )

          return
        }
        await api.atlasUnbindLinear(teamId, account.id.slice('workspace:'.length))
      },
      onSuccess: (_done, account) =>
        toast.success(t('{name} disconnected', { name: account.name })),
      onError: (err) => linearFailed(t('Could not disconnect'), err),
      onSettled: () => refreshLinear(teamId),
    },
    queryClient,
  )
}
