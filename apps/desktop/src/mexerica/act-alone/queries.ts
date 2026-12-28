import { queryOptions, useMutation, useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { bergaCapabilitiesQuery, bergaKeys } from '../berga/queries'
import { notesKeys, notesScope } from '../personal-notes/client'
import { peopleKeys, peopleScope } from '../personal-people/client'

import { readAction, readAlone, saveAlone, undoAction } from './client'

import type { AloneChange, AloneKind } from './types'

const aloneKey = (teamId: string, userId: string) =>
  [...bergaKeys.all(teamId, userId), 'alone'] as const
const actionKey = (teamId: string, userId: string, id: string) =>
  [...bergaKeys.all(teamId, userId), 'action', id] as const

/** The server keeps what was done without asking, with its undo (`actAlone: 1`). */
export function useActAlone(teamId: string): boolean {
  const userId = useCurrentUser()?.id ?? ''
  const check = useQuery(
    { ...bergaCapabilitiesQuery(teamId, userId), enabled: Boolean(teamId && userId) },
    queryClient,
  )

  return Boolean(teamId && userId) && !check.isError && check.data?.actAlone === true
}

export const aloneQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: aloneKey(teamId, userId),
    queryFn: () => readAlone(teamId),
    retry: false,
  })

export function useSaveAlone(teamId: string, userId: string) {
  return useMutation(
    {
      mutationFn: (change: AloneChange) => saveAlone(teamId, change),
      // A choice must never wait for a later connection.
      networkMode: 'always',
      onSuccess: (saved) => queryClient.setQueryData(aloneKey(teamId, userId), saved),
    },
    queryClient,
  )
}

/** What the undo put back, wherever the app shows it. */
function refresh(teamId: string, userId: string, kind: AloneKind) {
  const keys = {
    note: () => notesKeys.all(notesScope(teamId, userId)),
    person: () => peopleKeys.all(peopleScope(teamId, userId)),
    bot_face: () => queryKeys.agentSessions(teamId),
    rename: () => queryKeys.agentSessions(teamId),
    // My tasks keeps no cache of its own to refresh.
    task: () => [...bergaKeys.all(teamId, userId), 'history'],
  }

  return Promise.all([
    queryClient.invalidateQueries({ queryKey: keys[kind]() }),
    queryClient.invalidateQueries({ queryKey: [...bergaKeys.all(teamId, userId), 'history'] }),
  ])
}

export type UndoState = 'loading' | 'done' | 'busy' | 'undone' | 'changed' | 'failed' | 'gone'
type Target = { teamId: string; id: string; kind: AloneKind }

/** One action's undo. `known`: the list that shows it already says it can be undone. */
export function useActionUndo({ teamId, id, kind }: Target, known = false) {
  const userId = useCurrentUser()?.id ?? ''
  const kept = useQuery(
    {
      queryKey: actionKey(teamId, userId, id),
      queryFn: () => readAction(teamId, id),
      enabled: Boolean(userId) && !known,
      staleTime: 60_000,
      retry: false,
    },
    queryClient,
  )
  const undo = useMutation(
    {
      mutationFn: () => undoAction(teamId, id),
      networkMode: 'always',
      onSuccess: async (state) => {
        if (state === 'changed') return
        queryClient.setQueryData(actionKey(teamId, userId, id), state)
        await refresh(teamId, userId, kind)
      },
    },
    queryClient,
  )
  const state = (): UndoState => {
    if (undo.isPending) return 'busy'
    if (undo.isError) return 'failed'
    if (undo.data) return undo.data
    if (known || kept.isError) return 'done'

    return kept.data ?? 'loading'
  }

  return { state: state(), justUndone: undo.data === 'undone', run: () => undo.mutate() }
}
