import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useMemo } from 'react'

import { api } from '../../api'
import { isNetworkError, parseAtlasError } from '../../api/errors'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { refreshConnectionNames } from '../use-connection-names'

import { readStoredIndex, saveStoredIndex } from './catalog-index-store'
import { warmingRetry } from './catalog-warming'
import { catalogConnectError, setupRequestError } from './contract'
import { withoutMovedCopies } from './moved-copies'

import type { BotAccessChoice } from '../../../shared/mexerica/bot-access'
import type {
  CatalogConnectError,
  CatalogConnectionResult,
  CatalogProject,
  SetupRequestError,
} from './contract'

export const catalogKey = (teamId: string) =>
  [...queryKeys.team(teamId), 'composio-catalog'] as const

/** Old servers, self-hosted ones without the flag or the key: no catalog and no error. */
export const useCatalogCapabilities = (teamId: string) => useCatalogCapabilitiesQuery(teamId).data

export function useCatalogCapabilitiesQuery(teamId: string) {
  return useQuery(
    {
      queryKey: [...catalogKey(teamId), 'capabilities'],
      queryFn: () => api.atlasCatalogCapabilities(),
      staleTime: 5 * 60 * 1000,
    },
    queryClient,
  )
}

export function useCatalogConnections(teamId: string, enabled: boolean) {
  return useQuery(
    {
      queryKey: [...catalogKey(teamId), 'connections'],
      queryFn: () => api.atlasCatalogConnections(teamId),
      enabled,
    },
    queryClient,
  ).data
}

/** A Google service's direct accounts, without those listed as Mexerica Plugins rows (MEP-297). */
export function useDirectGoogleAccounts<T extends { id: string }>(teamId: string, accounts: T[]) {
  const caps = useCatalogCapabilities(teamId)
  const connections = useCatalogConnections(teamId, caps?.connections === true)

  return connections ? withoutMovedCopies(accounts, connections) : accounts
}

export function useCatalogServices(
  teamId: string,
  q: string,
  cursor: string | undefined,
  enabled = true,
) {
  return useQuery(
    {
      enabled,
      queryKey: [...catalogKey(teamId), 'services', q, cursor ?? ''],
      queryFn: () => api.atlasCatalogServices({ q, cursor, team: teamId }),
      staleTime: 60 * 1000,
    },
    queryClient,
  )
}

/**
 * The whole catalog in one list, when the server keeps it: the last list this computer saw shows
 * at once and a fresh one is read behind it, every 5 minutes at most. A server that does not
 * announce `index` gets nothing read and the saved list is not used.
 */
export function useCatalogIndex(teamId: string, enabled: boolean) {
  const stored = useMemo(() => (enabled ? readStoredIndex(teamId) : null), [enabled, teamId])

  return useQuery(
    {
      enabled,
      queryKey: [...catalogKey(teamId), 'index'],
      queryFn: async () => {
        const page = await api.atlasCatalogServices({ all: true, team: teamId })

        saveStoredIndex(teamId, page.items)

        return page.items
      },
      ...(stored ? { initialData: stored.items, initialDataUpdatedAt: stored.savedAt } : {}),
      staleTime: 5 * 60 * 1000,
      ...warmingRetry,
    },
    queryClient,
  )
}

export function useCatalogServicePages(teamId: string, q: string, enabled = true) {
  return useInfiniteQuery(
    {
      enabled,
      queryKey: [...catalogKey(teamId), 'service-pages', q],
      queryFn: ({ pageParam }) => api.atlasCatalogServices({ q, cursor: pageParam, team: teamId }),
      initialPageParam: undefined as string | undefined,
      getNextPageParam: (last) => last.nextCursor ?? undefined,
      staleTime: 60 * 1000,
    },
    queryClient,
  )
}

export function refreshCatalog(teamId: string) {
  void refreshConnectionNames(teamId)

  return queryClient.invalidateQueries({ queryKey: catalogKey(teamId) })
}

function connectMessage(reason: Exclude<CatalogConnectError, 'other_account'>) {
  switch (reason) {
    case 'cancelled':
      return t('The connection was cancelled.')
    case 'bots_changed':
      return t('Your list of Bots changed. Check it and confirm again.')
    case 'limit':
      return t('You reached the limit of catalog connections.')
    case 'pending_limit':
      return t('Too many connections in progress. Finish or wait a few minutes.')
    case 'needs_setup':
      return t('This service needs setup on the server before it can be connected.')
    case 'not_configured':
      return t('Connecting catalog services is not set up on this server.')
    case 'expired':
      return t('This sign-in expired or was started elsewhere. Start it again.')
    case 'service':
      return t('Could not reach the service. Try again.')
    case 'server':
      return t('Could not reach the server. Try again.')
    case 'failed':
      return t('The connection could not be finished. Try again.')
  }
}

export function showConnectError(reason: Exclude<CatalogConnectError, 'other_account'>) {
  toast.error(t('Could not connect the service'), connectMessage(reason))
}

export function useStartCatalogConnection(teamId: string) {
  return useMutation(
    {
      mutationFn: ({
        toolkit,
        reconnect,
        key,
        bots,
      }: {
        toolkit: string
        reconnect?: string
        key?: true
        /** Confirmed by the owner for a new account; saved only once it connects. */
        bots?: BotAccessChoice
      }) =>
        key
          ? api.atlasStartCatalogKeyConnection(teamId, toolkit, reconnect, bots)
          : api.atlasStartCatalogConnection(teamId, toolkit, reconnect, bots),
      onError: (err) => {
        const reason = isNetworkError(err)
          ? 'server'
          : catalogConnectError(parseAtlasError(err).code)

        showConnectError(reason === 'other_account' ? 'failed' : reason)
      },
    },
    queryClient,
  )
}

function setupRequestMessage(reason: SetupRequestError) {
  switch (reason) {
    case 'limit':
      return t('You reached the limit of setup requests.')
    case 'not_needed':
      return t('This service no longer needs setup. Refresh the list.')
    case 'unavailable':
      return t('Setup requests are not available on this server.')
    case 'failed':
      return t('The request could not be sent. Try again.')
  }
}

function showSetupRequestError(reason: SetupRequestError) {
  toast.error(t('Could not send the request'), setupRequestMessage(reason))
}

export function useRequestCatalogSetup(teamId: string) {
  return useMutation(
    {
      mutationFn: ({ toolkit }: { toolkit: string; name: string }) =>
        api.atlasRequestCatalogSetup(teamId, toolkit),
      onSuccess: (_result, { name }) => {
        toast.success(t('Setup requested for {name}', { name }))

        return refreshCatalog(teamId)
      },
      onError: (err) => {
        showSetupRequestError(setupRequestError(parseAtlasError(err).code))
      },
    },
    queryClient,
  )
}

export function useBindCatalogProject(teamId: string) {
  return useMutation(
    {
      mutationFn: ({ id, project }: { id: string; project: CatalogProject }) =>
        api.atlasBindCatalogProject(teamId, id, project),
      onSuccess: () => refreshCatalog(teamId),
      onError: (err) => toast.apiError(t('Could not confirm this project'), err),
    },
    queryClient,
  )
}

export function useRemoveCatalogConnection(teamId: string) {
  return useMutation(
    {
      mutationFn: (id: string) => api.atlasRemoveCatalogConnection(teamId, id),
      onError: (err) => toast.apiError(t('Could not remove the connection'), err),
      onSettled: () => refreshCatalog(teamId),
    },
    queryClient,
  )
}

/**
 * Listens for the browser coming back. The choices waiting for the member ("another account
 * was connected") live in the main process by team, so any window of that team shows them
 * and an expired flow no longer does.
 */
export function useCatalogConnectionReturn(teamId: string, enabled: boolean) {
  const waiting = useQuery(
    {
      queryKey: [...catalogKey(teamId), 'waiting'],
      queryFn: () => api.atlasWaitingCatalogConnections(teamId),
      enabled,
      refetchInterval: 60 * 1000,
    },
    queryClient,
  ).data
  const otherAccount = waiting?.[0] ?? null

  useEffect(() => {
    if (!enabled) return
    const handle = (result: CatalogConnectionResult) => {
      void refreshCatalog(teamId)
      if (result.teamId !== undefined && result.teamId !== teamId) return
      if ('connection' in result) {
        toast.success(t('{name} connected', { name: result.connection.displayName }))

        return
      }
      const reason = catalogConnectError(result.error)

      if (reason !== 'other_account') showConnectError(reason)
    }

    return api.onCatalogConnectionDeepLink(handle)
  }, [enabled, teamId])

  return {
    otherAccount,
    keepAsNew: async () => {
      if (!otherAccount) return
      const result = await api.atlasCatalogConnectionAsNew(otherAccount.state)

      void refreshCatalog(teamId)
      if ('connection' in result) {
        toast.success(t('{name} connected', { name: result.connection.displayName }))
      } else {
        const reason = catalogConnectError(result.error)

        showConnectError(reason === 'other_account' ? 'failed' : reason)
      }
    },
    discard: async () => {
      if (!otherAccount) return
      await api.atlasForgetCatalogConnection(otherAccount.state)
      void refreshCatalog(teamId)
    },
  }
}
