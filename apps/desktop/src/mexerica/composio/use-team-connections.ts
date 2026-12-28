import { useMutation, useQuery } from '@tanstack/react-query'

import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { teamConnectionError } from './team-contract'
import { catalogKey, refreshCatalog, showConnectError } from './use-catalog'

import type { TeamConnectionError } from './team-contract'

function teamMessage(reason: Exclude<TeamConnectionError, 'failed'>) {
  switch (reason) {
    case 'list_changed':
      return t('Someone changed this list meanwhile. Review it again and save.')
    case 'member_unknown':
      return t('Only people in the team can be allowed.')
    case 'changed':
      return t('The names changed meanwhile. Review the request again.')
    case 'name_unavailable':
      return t('This name is already used in the team. Choose another one.')
    case 'limit':
      return t('The limit of catalog connections was reached.')
    case 'forbidden':
      return t('You can no longer do this in this team.')
    case 'gone':
      return t('This connection or request no longer exists.')
    case 'unavailable':
      return t('Team connections are not available on this server.')
  }
}

/** Hand-written text for the answers the server documents; anything else goes through apiError. */
function showTeamError(title: string, err: unknown) {
  const reason = teamConnectionError(err)

  if (reason === 'failed') toast.apiError(title, err)
  else toast.error(title, teamMessage(reason))
}

export const useTeamConnections = (teamId: string, enabled: boolean) =>
  useTeamConnectionsQuery(teamId, enabled).data

export function useTeamConnectionsQuery(teamId: string, enabled: boolean) {
  return useQuery(
    {
      queryKey: [...catalogKey(teamId), 'team-connections'],
      queryFn: () => api.atlasTeamConnections(teamId),
      enabled,
    },
    queryClient,
  )
}

export function useShareRequests(teamId: string) {
  return useQuery(
    {
      queryKey: [...catalogKey(teamId), 'share-requests'],
      queryFn: () => api.atlasShareRequests(teamId),
      refetchInterval: 60 * 1000,
    },
    queryClient,
  ).data
}

export function useStartTeamConnection(teamId: string) {
  return useMutation(
    {
      mutationFn: ({ toolkit, reconnect }: { toolkit: string; reconnect?: string }) =>
        api.atlasStartTeamConnection(teamId, toolkit, reconnect),
      onError: () => showConnectError('failed'),
    },
    queryClient,
  )
}

export function useSetTeamMembers(teamId: string) {
  return useMutation(
    {
      mutationFn: ({
        id,
        members,
        revision,
      }: {
        id: string
        members: string[]
        revision: number
      }) => api.atlasSetTeamConnectionMembers(teamId, id, members, revision),
      onError: (err) => showTeamError(t('Could not save who can use it'), err),
      onSettled: () => refreshCatalog(teamId),
    },
    queryClient,
  )
}

export function useRemoveTeamConnection(teamId: string) {
  return useMutation(
    {
      mutationFn: (id: string) => api.atlasRemoveTeamConnection(teamId, id),
      onError: (err) => showTeamError(t('Could not remove the connection'), err),
      onSettled: () => refreshCatalog(teamId),
    },
    queryClient,
  )
}

export function useRequestShare(teamId: string) {
  return useMutation(
    {
      mutationFn: (id: string) => api.atlasRequestShare(teamId, id),
      onSuccess: () => toast.success(t('Request sent. An administrator of the team reviews it.')),
      onError: (err) => {
        if (teamConnectionError(err) !== 'gone') {
          showTeamError(t('Could not ask to share it'), err)

          return
        }
        toast.error(t('Could not ask to share it'), t('Could not share this connection.'))
      },
    },
    queryClient,
  )
}

export function useApproveShare(teamId: string) {
  return useMutation(
    {
      mutationFn: ({
        connectionId,
        revision,
        name,
      }: {
        connectionId: string
        revision: number
        name?: string
      }) => api.atlasApproveShare(teamId, connectionId, revision, name),
      onError: (err) => showTeamError(t('Could not approve the request'), err),
      onSettled: () => refreshCatalog(teamId),
    },
    queryClient,
  )
}

export function useDeclineShare(teamId: string) {
  return useMutation(
    {
      mutationFn: (connectionId: string) => api.atlasDeclineShare(teamId, connectionId),
      onError: (err) => showTeamError(t('Could not decline the request'), err),
      onSettled: () => refreshCatalog(teamId),
    },
    queryClient,
  )
}

export function useUnshareConnection(teamId: string) {
  return useMutation(
    {
      mutationFn: (connectionId: string) => api.atlasUnshareConnection(teamId, connectionId),
      onError: (err) => {
        if (teamConnectionError(err) !== 'gone') {
          showTeamError(t('Could not make it private'), err)

          return
        }
        toast.error(
          t('Could not make it private'),
          t(
            'Only a connection shared from a member’s own account goes back to private, by that member or an administrator.',
          ),
        )
      },
      onSettled: () => refreshCatalog(teamId),
    },
    queryClient,
  )
}
