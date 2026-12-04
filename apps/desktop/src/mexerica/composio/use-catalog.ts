import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useSyncExternalStore } from 'react'

import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { refreshConnectionNames } from '../use-connection-names'

import { catalogConnectError } from './contract'

import type { CatalogConnectError, CatalogConnectionResult } from './contract'

const catalogKey = (teamId: string) => [...queryKeys.team(teamId), 'composio-catalog'] as const

/** Old servers, self-hosted ones without the flag or the key: no catalog and no error. */
export function useCatalogCapabilities(teamId: string) {
  return useQuery(
    {
      queryKey: [...catalogKey(teamId), 'capabilities'],
      queryFn: () => api.atlasCatalogCapabilities(),
      staleTime: 5 * 60 * 1000,
    },
    queryClient,
  ).data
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

export function useCatalogServices(teamId: string, q: string, cursor: string | undefined) {
  return useQuery(
    {
      queryKey: [...catalogKey(teamId), 'services', q, cursor ?? ''],
      queryFn: () => api.atlasCatalogServices({ q, cursor }),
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
    case 'limit':
      return t('You reached the limit of catalog connections.')
    case 'pending_limit':
      return t('Too many connections in progress. Finish or wait a few minutes.')
    case 'needs_setup':
      return t('This service needs setup on the server before it can be connected.')
    case 'not_configured':
      return t('Connecting catalog services is not set up on this server.')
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
      mutationFn: ({ toolkit, reconnect }: { toolkit: string; reconnect?: string }) =>
        api.atlasStartCatalogConnection(teamId, toolkit, reconnect),
      onError: (err) => {
        const reason = catalogConnectError(parseAtlasError(err).code)

        showConnectError(reason === 'other_account' ? 'failed' : reason)
      },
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

// Choices still waiting for the member, by team, so a return for another team is kept until
// that team's page asks, the member decides, or the flow expires in the main process.
const waitingByTeam = new Map<string, string[]>()
const waitingListeners = new Set<() => void>()
let waitingVersion = 0

function setTeamWaiting(teamId: string, update: (states: string[]) => string[]) {
  const next = update(waitingByTeam.get(teamId) ?? [])

  if (next.length > 0) waitingByTeam.set(teamId, next)
  else waitingByTeam.delete(teamId)
  waitingVersion += 1
  for (const listener of waitingListeners) listener()
}

function subscribeWaiting(listener: () => void) {
  waitingListeners.add(listener)

  return () => {
    waitingListeners.delete(listener)
  }
}

/**
 * Listens for the browser coming back. Returns the state waiting for the member's choice when
 * Composio connected another account than the one being reconnected. A return for a flow
 * another team started waits for that team's page.
 */
export function useCatalogConnectionReturn(teamId: string, enabled: boolean) {
  useSyncExternalStore(subscribeWaiting, () => waitingVersion)
  const otherAccount = waitingByTeam.get(teamId)?.[0] ?? null

  useEffect(() => {
    if (!enabled) return
    const handle = (result: CatalogConnectionResult) => {
      const owner = result.teamId ?? teamId
      const reason = 'connection' in result ? null : catalogConnectError(result.error)

      if (reason === 'other_account' && result.state) {
        const { state } = result

        setTeamWaiting(owner, (states) => (states.includes(state) ? states : [...states, state]))
      }
      if (owner !== teamId) return
      void refreshCatalog(teamId)
      if ('connection' in result) {
        toast.success(t('{name} connected', { name: result.connection.displayName }))
      } else if (reason && reason !== 'other_account') {
        showConnectError(reason)
      }
    }

    return api.onCatalogConnectionDeepLink(handle)
  }, [enabled, teamId])

  const done = (state: string) =>
    setTeamWaiting(teamId, (states) => states.filter((s) => s !== state))

  return {
    otherAccount,
    keepAsNew: async () => {
      if (!otherAccount) return
      const state = otherAccount

      done(state)
      const result = await api.atlasCatalogConnectionAsNew(state)

      void refreshCatalog(teamId)
      if ('connection' in result) {
        toast.success(t('{name} connected', { name: result.connection.displayName }))
      } else {
        const reason = catalogConnectError(result.error)

        showConnectError(reason === 'other_account' ? 'failed' : reason)
      }
    },
    discard: () => {
      if (!otherAccount) return
      void api.atlasForgetCatalogConnection(otherAccount)
      done(otherAccount)
    },
  }
}
