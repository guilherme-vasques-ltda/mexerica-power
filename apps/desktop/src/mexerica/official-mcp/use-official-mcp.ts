import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { officialMcpError, officialMcpName } from '../../../shared/mexerica/official-mcp'
import { officialMcpErrorText } from './copy'

import type {
  OfficialMcpId,
  OfficialMcpProvider,
  OfficialMcpReturn,
} from '../../../shared/mexerica/official-mcp'

export const officialMcpKey = (teamId: string) =>
  [...queryKeys.team(teamId), 'official-mcp'] as const

const refresh = (teamId: string) =>
  queryClient.invalidateQueries({ queryKey: officialMcpKey(teamId) })

/** The person's official connectors; null on a server from before them, which shows no card. */
export function useOfficialMcp(teamId: string, enabled = true): OfficialMcpProvider[] | null {
  return (
    useQuery(
      {
        queryKey: officialMcpKey(teamId),
        queryFn: () => window.api.mexericaOfficialMcpList(teamId),
        enabled: enabled && teamId !== '',
        staleTime: 60 * 1000,
      },
      queryClient,
    ).data ?? null
  )
}

/** Opens the provider's sign-in in the system browser; a broad-only one needs the acceptance. */
export function useStartOfficialMcp(teamId: string) {
  return useMutation(
    {
      mutationFn: ({ id, acceptBroad }: { id: OfficialMcpId; acceptBroad?: boolean }) =>
        window.api.mexericaStartOfficialMcp(teamId, id, acceptBroad),
      onError: (err) => toast.apiError(t('Could not start the sign-in'), err),
    },
    queryClient,
  )
}

/** Disconnects; when the provider did not confirm, says to revoke the access on its site too. */
export function useDisconnectOfficialMcp(teamId: string) {
  return useMutation(
    {
      mutationFn: ({ id }: { id: OfficialMcpId; name: string }) =>
        window.api.mexericaDisconnectOfficialMcp(teamId, id),
      onSuccess: ({ revoked }, { name }) => {
        if (revoked) toast.success(t('{name} disconnected', { name }))
        else {
          toast.error(
            t('{name} disconnected here', { name }),
            t('{name} did not confirm the access was revoked. Revoke it on the {name} site too.', {
              name,
            }),
          )
        }
      },
      onError: (err) => toast.apiError(t('Could not disconnect'), err),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

/** Allows or stops one Bot of the person on a connection; the rest of the list stays. */
export function useOfficialMcpBot(teamId: string) {
  return useMutation(
    {
      mutationFn: ({
        provider,
        botId,
        allowed,
      }: {
        provider: OfficialMcpProvider
        botId: string
        allowed: boolean
      }) => {
        const current = provider.connection?.botIds ?? []
        const botIds = allowed
          ? [...new Set([...current, botId])]
          : current.filter((id) => id !== botId)

        return window.api.mexericaSetOfficialMcpBots(teamId, provider.id, botIds)
      },
      onError: (err) => toast.apiError(t('Could not change the Bot access'), err),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

/** What a finished sign-in shows; another team's return only refreshes its list. */
export function showOfficialMcpReturn(teamId: string, result: OfficialMcpReturn) {
  if (result.teamId !== undefined && result.teamId !== teamId) return
  if ('connection' in result) {
    toast.success(t('{name} connected', { name: officialMcpName(result.provider) }))

    return
  }
  const title = result.provider
    ? t('Could not connect {name}', { name: officialMcpName(result.provider) })
    : t('Could not finish the sign-in')

  toast.error(title, officialMcpErrorText(officialMcpError(result.error)))
}

/** Listens for the browser coming back; main already finished the sign-in. */
export function useOfficialMcpReturn(teamId: string) {
  useEffect(
    () =>
      window.api.onOfficialMcpDeepLink((result) => {
        if (result.teamId) void refresh(result.teamId)
        showOfficialMcpReturn(teamId, result)
      }),
    [teamId],
  )
}
