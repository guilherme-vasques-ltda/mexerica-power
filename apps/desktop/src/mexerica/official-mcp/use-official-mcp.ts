import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'

import { officialMcpName } from '../../../shared/mexerica/official-mcp'
import { officialMcpError } from '../../../shared/mexerica/official-mcp-errors'
import { parseAtlasError } from '../../api/errors'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { announce } from '../a11y/announce'
import { withCurrentBots } from '../composio/use-catalog'

import { officialMcpErrorText } from './copy'

import type {
  OfficialMcpConnection,
  OfficialMcpId,
  OfficialMcpProvider,
  OfficialMcpReturn,
} from '../../../shared/mexerica/official-mcp'
import type { OfficialMcpSignInTarget } from './window-api'

/** One account of the person, as the page acts on it. */
export type OfficialMcpAccount = { id: OfficialMcpId; connection: string; name: string }

export const officialMcpKey = (teamId: string) =>
  [...queryKeys.team(teamId), 'official-mcp'] as const

const refresh = (teamId: string) =>
  queryClient.invalidateQueries({ queryKey: officialMcpKey(teamId) })

export function useOfficialMcpList(teamId: string, enabled = true) {
  return useQuery(
    {
      queryKey: officialMcpKey(teamId),
      queryFn: () => window.api.mexericaOfficialMcpList(teamId),
      enabled: enabled && teamId !== '',
      staleTime: 60 * 1000,
    },
    queryClient,
  )
}

/** The person's official connectors; null on a server from before them, which shows no card. */
export const useOfficialMcp = (teamId: string, enabled = true): OfficialMcpProvider[] | null =>
  useOfficialMcpList(teamId, enabled).data ?? null

/** Opens the provider's sign-in in the system browser; a broad-only one needs the acceptance. */
export function useStartOfficialMcp(teamId: string) {
  return useMutation(
    {
      mutationFn: ({
        id,
        acceptBroad,
        target,
      }: {
        id: OfficialMcpId
        acceptBroad?: boolean
        target?: OfficialMcpSignInTarget
      }) =>
        withCurrentBots(
          teamId,
          window.api.mexericaStartOfficialMcp(teamId, id, acceptBroad, target),
        ),
      onMutate: ({ id }) => {
        if (id === 'keepa') announce(t('Connecting…'))
      },
      onError: (err, { id }) => {
        const known = officialMcpError(parseAtlasError(err).code)
        const reason = id === 'keepa' || known === 'bots_changed' ? known : 'failed'

        if (reason !== 'failed') {
          toast.error(
            t('Could not connect {name}', { name: officialMcpName(id) }),
            officialMcpErrorText(reason),
          )
        } else toast.apiError(t('Could not start the sign-in'), err)
      },
    },
    queryClient,
  )
}

/**
 * Disconnects one account (or, on a server with one account per provider, the only one); when the
 * provider did not confirm, says to revoke the access on its site too.
 */
export function useDisconnectOfficialMcp(teamId: string) {
  return useMutation(
    {
      mutationFn: ({ id, connection }: { id: OfficialMcpId; name: string; connection?: string }) =>
        connection
          ? window.api.mexericaDisconnectOfficialMcpAccount(teamId, id, connection)
          : window.api.mexericaDisconnectOfficialMcp(teamId, id),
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

/** Renames one account; an empty name gives back the service's name, numbered when taken. */
export function useRenameOfficialMcp(teamId: string) {
  return useMutation(
    {
      mutationFn: ({ id, connection, name }: Omit<OfficialMcpAccount, 'name'> & { name: string }) =>
        window.api.mexericaRenameOfficialMcp(teamId, id, connection, name.trim() || null),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

/** Allows or stops one Bot on one account; the list shows the change before the server answers. */
export function useOfficialMcpBot(teamId: string) {
  return useMutation(
    {
      mutationFn: ({
        id,
        connection,
        botId,
        allowed,
      }: Omit<OfficialMcpAccount, 'name'> & { botId: string; allowed: boolean }) =>
        window.api.mexericaSetOfficialMcpBot(teamId, id, connection, botId, allowed),
      onMutate: async ({ id, connection, botId, allowed }) => {
        await queryClient.cancelQueries({ queryKey: officialMcpKey(teamId) })
        const toggle = (row: OfficialMcpConnection): OfficialMcpConnection =>
          row.id !== connection
            ? row
            : {
                ...row,
                botIds: allowed
                  ? [...new Set([...row.botIds, botId])]
                  : row.botIds.filter((bot) => bot !== botId),
              }

        queryClient.setQueryData<OfficialMcpProvider[] | null>(officialMcpKey(teamId), (list) =>
          list?.map((provider) =>
            provider.id !== id
              ? provider
              : {
                  ...provider,
                  ...(provider.connection && { connection: toggle(provider.connection) }),
                  ...(provider.connections && { connections: provider.connections.map(toggle) }),
                },
          ),
        )
      },
      onError: (err) => toast.apiError(t('Could not change the Bot access'), err),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

/** Whether the Bots made later get one account. */
export function useOfficialMcpNewBots(teamId: string) {
  return useMutation(
    {
      mutationFn: ({
        id,
        connection,
        allowed,
      }: Omit<OfficialMcpAccount, 'name'> & { allowed: boolean }) =>
        window.api.mexericaSetOfficialMcpNewBots(teamId, id, connection, allowed),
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
