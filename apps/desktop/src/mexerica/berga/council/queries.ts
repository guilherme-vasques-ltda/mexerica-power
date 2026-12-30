import { queryOptions, useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { request } from '../client'
import { bergaCapabilitiesQuery, bergaKeys } from '../queries'

import { isCouncilOpen } from './model'

import type {
  CouncilAction,
  CouncilOffer,
  CouncilRequest,
  CouncilScope,
} from '../../../../shared/mexerica/council'

const OPEN_MS = 4000
const IDLE_MS = 30_000

const pace = (requests: CouncilRequest[] = []) =>
  requests.some(({ status }) => isCouncilOpen(status)) ? OPEN_MS : IDLE_MS

const councilKeys = {
  all: ({ teamId, userId }: CouncilScope) => [...bergaKeys.all(teamId, userId), 'council'] as const,
  list: (scope: CouncilScope, originSessionId?: string) =>
    [...councilKeys.all(scope), 'requests', originSessionId ?? null] as const,
  details: (scope: CouncilScope, id: string) => [...councilKeys.all(scope), 'request', id] as const,
  settings: (scope: CouncilScope) => [...councilKeys.all(scope), 'settings'] as const,
  offer: (scope: CouncilScope, sessionId: string, questionId: string, revision: number) =>
    [...councilKeys.all(scope), 'offer', sessionId, questionId, revision] as const,
}

function send<T>({ teamId, userId }: CouncilScope, command: CouncilAction): Promise<T> {
  return request(teamId, { kind: 'council', userId, command }) as Promise<T>
}

export function useCouncilAvailable({ teamId, userId }: CouncilScope) {
  const capabilities = useQuery(
    { ...bergaCapabilitiesQuery(teamId, userId), enabled: Boolean(teamId && userId) },
    queryClient,
  )

  return !capabilities.isError && capabilities.data?.council === true
}

function requestsOptions(scope: CouncilScope, originSessionId?: string) {
  return queryOptions({
    queryKey: councilKeys.list(scope, originSessionId),
    queryFn: async () =>
      (
        await send<{ requests: CouncilRequest[] }>(scope, {
          action: 'list',
          originSessionId,
        })
      ).requests,
    staleTime: 0,
    refetchInterval: (query) => pace(query.state.data),
  })
}

export function useCouncilRequests(scope: CouncilScope, originSessionId?: string) {
  return useQuery(requestsOptions(scope, originSessionId), queryClient)
}

export function useCouncilRequest(scope: CouncilScope, id: string) {
  return useQuery(
    {
      queryKey: councilKeys.details(scope, id),
      queryFn: () => send<CouncilRequest>(scope, { action: 'get', id }),
      staleTime: 0,
      refetchInterval: (query) => pace(query.state.data && [query.state.data]),
    },
    queryClient,
  )
}

export function useCouncilSettings(scope: CouncilScope) {
  return useQuery(
    {
      queryKey: councilKeys.settings(scope),
      queryFn: () => send<{ enabled: boolean }>(scope, { action: 'settings' }),
      refetchInterval: 30_000,
    },
    queryClient,
  )
}

export function useCouncilOffer(
  scope: CouncilScope,
  sessionId: string,
  questionId: string,
  revision: number,
) {
  return useQuery(
    {
      queryKey: councilKeys.offer(scope, sessionId, questionId, revision),
      queryFn: async () =>
        (await send<{ offer?: CouncilOffer }>(scope, { action: 'offer', sessionId, questionId }))
          .offer ?? null,
      staleTime: 0,
      refetchInterval: OPEN_MS,
    },
    queryClient,
  )
}

export function useCouncilWrite<T>(scope: CouncilScope) {
  return useMutation(
    {
      mutationFn: (command: CouncilAction) => send<T>(scope, command),
      onSuccess: (_answer, command) => {
        if (command.action === 'preview' || command.action === 'prepareOffer') return

        void queryClient.invalidateQueries({ queryKey: councilKeys.all(scope) })
      },
      onError: (error) => {
        toast.apiError(t('Could not update Council'), error, {
          safeDescription: councilError,
        })
        void queryClient.invalidateQueries({ queryKey: councilKeys.all(scope) })
      },
    },
    queryClient,
  )
}

function councilError(code: string | undefined) {
  switch (code) {
    case 'council_disabled':
      return t('Council is off.')
    case 'council_second_opinion_unavailable':
      return t('Second opinion unavailable')
    case 'council_isolation_unavailable':
      return t('Council is unavailable because separate reviews cannot run.')
    case 'council_changed':
      return t('This draft changed. Review it before you continue.')
    case 'council_not_found':
      return t('Could not load Council.')
    case 'council_action_unavailable':
      return t('Unavailable')
    case undefined:
    default:
      return t('Check your connection and try again.')
  }
}
