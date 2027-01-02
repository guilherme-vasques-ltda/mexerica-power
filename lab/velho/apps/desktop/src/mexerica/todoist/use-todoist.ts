import { queryOptions, useMutation, useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'

import { todoistError } from '../../../shared/mexerica/todoist'
import { parseAtlasError } from '../../api/errors'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { withCurrentBots } from '../composio/use-catalog'

import { todoistErrorText } from './copy'

import type { BotAccessChoice } from '../../../shared/mexerica/bot-access'
import type {
  TodoistDraftAccess,
  TodoistEffect,
  TodoistError,
  TodoistProjectChoice,
  TodoistPurpose,
  TodoistReturn,
  TodoistState,
} from '../../../shared/mexerica/todoist'

export const todoistKey = (teamId: string) => [...queryKeys.team(teamId), 'todoist'] as const

/** The projects are read apart, and only while an account is connected. */
const refresh = (teamId: string, exact = true) =>
  queryClient.invalidateQueries({ queryKey: todoistKey(teamId), exact })

/** How soon to look again: often while a sync runs, now and then while one is on; 0 is never. */
function pollEvery(state: TodoistState | null | undefined): number {
  const link = state?.sync.link

  if (!link) return 0
  if (link.running || (link.state === 'active' && link.syncedAt === null)) return 3_000

  return link.state === 'active' ? 30_000 : 0
}

const accountQuery = (teamId: string) =>
  queryOptions({
    queryKey: todoistKey(teamId),
    queryFn: () => window.api.mexericaTodoistList(teamId),
  })

const projectQuery = (teamId: string, purpose: TodoistPurpose) =>
  queryOptions({
    queryKey: [...todoistKey(teamId), 'projects', purpose],
    queryFn: () => window.api.mexericaTodoistProjects(teamId, purpose),
  })

export async function currentReaderAccount(teamId: string, draft = false) {
  const state = await queryClient.query({ ...accountQuery(teamId), staleTime: 0 })

  if (!state?.available || !state.openTasks || state.bots?.status !== 'active') return null
  if (draft && !state.draftAccess) return null

  return state.bots
}

export async function currentAccess(teamId: string, draft = false) {
  const account = await currentReaderAccount(teamId, draft)

  if (!account) return null
  const projects = await queryClient.query({ ...projectQuery(teamId, 'bots'), staleTime: 0 })

  return { account, projects }
}

/** The person's Todoist; null on a server from before it, which hides the card. */
export function useTodoist(teamId: string, watch = false) {
  return useQuery(
    {
      ...accountQuery(teamId),
      enabled: teamId !== '',
      staleTime: 60 * 1000,
      refetchInterval: (query) => (watch ? pollEvery(query.state.data) : 0),
    },
    queryClient,
  )
}

export function useTodoistProjects(teamId: string, purpose: TodoistPurpose, enabled: boolean) {
  return useQuery(
    {
      ...projectQuery(teamId, purpose),
      enabled,
      staleTime: 60 * 1000,
    },
    queryClient,
  )
}

export function todoistFailed(title: string, err: unknown) {
  const reason = todoistError(parseAtlasError(err).code)

  if (reason === 'failed') toast.apiError(title, err)
  else toast.error(title, todoistErrorText(reason))
}

/** One change on the server; whatever it answered, the page reads the state again. */
function useChange<Input, Result>(
  teamId: string,
  failure: () => string,
  run: (input: Input) => Promise<Result>,
) {
  return useMutation(
    {
      mutationFn: run,
      onError: (err) => todoistFailed(failure(), err),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

/** Opens Todoist's sign-in in the system browser. */
export const useStartTodoist = (teamId: string) =>
  useChange(
    teamId,
    () => t('Could not start the sign-in'),
    ({ purpose, bots }: { purpose: TodoistPurpose; bots?: BotAccessChoice }) =>
      bots
        ? withCurrentBots(teamId, window.api.mexericaTodoistStart(teamId, purpose, bots))
        : window.api.mexericaTodoistStart(teamId, purpose),
  )

export function useDisconnectTodoist(teamId: string) {
  return useChange(
    teamId,
    () => t('Could not disconnect'),
    async (purpose: TodoistPurpose) => {
      const { revoked } = await window.api.mexericaTodoistDisconnect(teamId, purpose)

      if (revoked) toast.success(t('{name} disconnected', { name: 'Todoist' }))
      else {
        toast.error(
          t('{name} disconnected', { name: 'Todoist' }),
          t('Todoist did not confirm. Remove Mexerica in Todoist too, in Settings → Integrations.'),
        )
      }
    },
  )
}

export const useTodoistBot = (teamId: string) =>
  useChange(
    teamId,
    () => t('Could not change what this Bot may do'),
    (input: { botId: string; effects: TodoistEffect[] }) =>
      window.api.mexericaTodoistSetBot(teamId, input.botId, input.effects),
  )

/** Whether the Bots made later get the account. */
export const useTodoistNewBots = (teamId: string) =>
  useChange(
    teamId,
    () => t('Could not save'),
    (allowed: boolean) => window.api.mexericaTodoistSetNewBots(teamId, allowed),
  )

export const useSaveTodoistDraftAccess = (teamId: string) =>
  useChange(
    teamId,
    () => t('Could not save'),
    (choice: TodoistDraftAccess) => window.api.mexericaTodoistSaveDraftAccess(teamId, choice),
  )

export const useSetTodoistProjects = (teamId: string) =>
  useChange(
    teamId,
    () => t('Could not save'),
    (choice: TodoistProjectChoice) => window.api.mexericaTodoistSetProjects(teamId, choice),
  )

/** Every step of the sync, each one started by the person. */
export function useTodoistSync(teamId: string) {
  const failure = () => t('Could not change the sync')
  const { api } = window

  return {
    preview: useMutation(
      {
        mutationFn: (choice: Parameters<typeof api.mexericaTodoistPreviewSync>[1]) =>
          api.mexericaTodoistPreviewSync(teamId, choice),
        onError: (err) => todoistFailed(t('Could not compare the two sides'), err),
      },
      queryClient,
    ),
    start: useChange(
      teamId,
      failure,
      (choice: Parameters<typeof api.mexericaTodoistStartSync>[1]) =>
        api.mexericaTodoistStartSync(teamId, choice),
    ),
    pause: useChange(teamId, failure, (paused: boolean) =>
      api.mexericaTodoistPauseSync(teamId, paused),
    ),
    now: useChange(teamId, failure, (_: undefined) => api.mexericaTodoistSyncNow(teamId)),
    resolve: useChange(
      teamId,
      failure,
      (answer: Parameters<typeof api.mexericaTodoistResolve>[1]) =>
        api.mexericaTodoistResolve(teamId, answer),
    ),
    stop: useChange(teamId, failure, (_: undefined) => api.mexericaTodoistStopSync(teamId)),
  }
}

/** Listens for the browser coming back; main already finished the sign-in. */
export function useTodoistReturn(
  teamId: string,
  notify = true,
  onDraftReturn?: (error?: TodoistError) => void,
) {
  useEffect(
    () =>
      window.api.onTodoistDeepLink?.((result: TodoistReturn) => {
        if (!notify) {
          if (result.teamId !== teamId) return
          if ('purpose' in result) {
            if (result.purpose === 'bots') {
              void refresh(teamId, false)
              onDraftReturn?.()
            }
          } else if (result.sourcePurpose === 'bots') {
            onDraftReturn?.(todoistError(result.error))
          }

          return
        }
        if (result.teamId) void refresh(result.teamId, false)
        if (result.teamId !== undefined && result.teamId !== teamId) return
        if ('purpose' in result) toast.success(t('{name} connected', { name: 'Todoist' }))
        else {
          toast.error(t('Could not connect Todoist'), todoistErrorText(todoistError(result.error)))
        }
      }),
    [teamId, notify, onDraftReturn],
  )
}
