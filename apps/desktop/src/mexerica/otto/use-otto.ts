import { useMutation, useQuery } from '@tanstack/react-query'

import { parseAtlasError } from '../../api/errors'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { withCurrentBots } from '../composio/use-catalog'

import { ottoErrorText } from './copy'

import type { BotAccessChoice } from '../../../shared/mexerica/bot-access'

export const ottoKey = (teamId: string) => [...queryKeys.team(teamId), 'otto'] as const

const refresh = (teamId: string) => queryClient.invalidateQueries({ queryKey: ottoKey(teamId) })

function failed(title: string) {
  return (err: unknown) => {
    const text = ottoErrorText(parseAtlasError(err).code)

    if (text) toast.error(title, text)
    else toast.apiError(title, err)
  }
}

/** The person's Otto accounts; null on a server from before Otto, which hides the card. */
export function useOtto(teamId: string, enabled = true) {
  return useQuery(
    {
      queryKey: ottoKey(teamId),
      queryFn: () => window.api.mexericaOttoList(teamId),
      enabled: enabled && teamId !== '',
      staleTime: 60 * 1000,
    },
    queryClient,
  )
}

export function useConnectOtto(teamId: string) {
  return useMutation(
    {
      mutationFn: ({ key, bots }: { key: string; bots?: BotAccessChoice }) =>
        bots
          ? withCurrentBots(teamId, window.api.mexericaOttoConnect(teamId, key, undefined, bots))
          : window.api.mexericaOttoConnect(teamId, key),
      onSuccess: (account) => toast.success(t('{name} connected', { name: account.name })),
      onError: failed(t('Could not connect Otto')),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

export function useRenameOtto(teamId: string) {
  return useMutation(
    {
      mutationFn: ({ id, name }: { id: string; name: string }) =>
        window.api.mexericaOttoRename(teamId, id, name),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

export function useRefreshOtto(teamId: string) {
  return useMutation(
    {
      mutationFn: (id: string) => window.api.mexericaOttoRefresh(teamId, id),
      onError: failed(t('Could not update')),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

export function useOttoBot(teamId: string) {
  return useMutation(
    {
      mutationFn: ({ id, botId, allowed }: { id: string; botId: string; allowed: boolean }) =>
        window.api.mexericaOttoSetBot(teamId, id, botId, allowed),
      onError: failed(t('Could not save')),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

/** Whether the Bots made later get one account. */
export function useOttoNewBots(teamId: string) {
  return useMutation(
    {
      mutationFn: ({ id, allowed }: { id: string; allowed: boolean }) =>
        window.api.mexericaOttoSetNewBots(teamId, id, allowed),
      onError: failed(t('Could not save')),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

export function useDisconnectOtto(teamId: string) {
  return useMutation(
    {
      mutationFn: (account: { id: string; name: string }) =>
        window.api.mexericaOttoDisconnect(teamId, account.id),
      onSuccess: (_done, account) =>
        toast.success(t('{name} disconnected', { name: account.name })),
      onError: failed(t('Could not disconnect')),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}
