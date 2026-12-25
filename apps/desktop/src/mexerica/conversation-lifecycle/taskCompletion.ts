import { useMutation, useQuery } from '@tanstack/react-query'
import { useCallback } from 'react'

import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { announce } from '../a11y/announce'

import { conversationLifecycleKey } from './queries'
import { withLifecycle } from './sharedListing'

import type {
  TaskCompletionAction,
  TaskCompletionPreference,
} from '../../../shared/mexerica/task-completion.ts'
import type { AgentConversation } from '../../api/agent-types'
import type { ConversationLifecycle } from './contract'

export const taskCompletionPreferenceKey = ['mexerica', 'task-completion-preference'] as const

/** The account's automatic Task completion; an older server answers `supported: false`. */
export function useTaskCompletionPreference() {
  return useQuery(
    {
      queryKey: taskCompletionPreferenceKey,
      queryFn: async (): Promise<TaskCompletionPreference> => {
        const reply = await api.mexericaTaskCompletion({ type: 'read' })

        return reply.supported ? { supported: true, enabled: reply.enabled } : { supported: false }
      },
      staleTime: 5 * 60_000,
      retry: false,
    },
    queryClient,
  )
}

/** Lists and details ask for automatic completion only when the server announced it. */
export function useTaskCompletionSupported(): boolean {
  return useTaskCompletionPreference().data?.supported === true
}

const refreshLists = () =>
  queryClient.invalidateQueries({
    // The whole lists too: a filtered one may be taken from them (sharedListing).
    predicate: ({ queryKey }) =>
      queryKey.includes('task-completion') || queryKey[2] === 'agent-sessions',
  })

/** Turns automatic completion on or off for the account, on every device. */
export function useSetTaskCompletionPreference() {
  return useMutation(
    {
      mutationFn: (enabled: boolean) => api.mexericaTaskCompletion({ type: 'set', enabled }),
      onSuccess: (reply) => {
        const preference: TaskCompletionPreference = reply.supported
          ? { supported: true, enabled: reply.enabled }
          : { supported: false }

        queryClient.setQueryData(taskCompletionPreferenceKey, preference)
        void refreshLists()
      },
      onError: (err) => toast.apiError(t('Could not save the setting'), err),
    },
    queryClient,
  )
}

/** Undo, Never and Allow for one Task; a failure is shown and returns null. */
export function useTaskCompletionAction(teamId: string) {
  const mutation = useMutation(
    {
      mutationFn: async ({
        sessionId,
        action,
      }: {
        sessionId: string
        action: TaskCompletionAction
      }) => {
        const reply = await api.mexericaTaskCompletion({ type: 'task', teamId, sessionId, action })

        if (!('result' in reply)) throw new Error('unsupported')

        return reply.result.lifecycle
      },
      onSuccess: (lifecycle, { sessionId }) => {
        queryClient.setQueriesData<AgentConversation[]>(
          { queryKey: queryKeys.agentSessions(teamId) },
          (rows) =>
            Array.isArray(rows)
              ? rows.map((row) =>
                  row.sessionId === sessionId ? withLifecycle(row, lifecycle) : row,
                )
              : undefined,
        )
        void queryClient.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
        void queryClient.invalidateQueries({
          queryKey: conversationLifecycleKey(teamId, sessionId),
        })
      },
    },
    queryClient,
  )

  const run = useCallback(
    async (
      sessionId: string,
      action: TaskCompletionAction,
    ): Promise<ConversationLifecycle | null> => {
      try {
        const lifecycle = await mutation.mutateAsync({ sessionId, action })
        const again = lifecycle.automaticCompletion?.completedAt

        if (action.automaticCompletion === 'undo' && again)
          toast.info(t('Another merged pull request completed this Task again.'))
        else if (action.automaticCompletion !== 'allow' && !lifecycle.settledAt)
          announce(t('Task back in Active'))

        return lifecycle
      } catch (err) {
        toast.apiError(t('Could not change the Task'), err)

        return null
      }
    },
    [mutation],
  )

  return { run, pending: mutation.isPending }
}

/** What a Task row's menu needs: null when the server does not offer automatic completion. */
export type TaskCompletionMenu = ReturnType<typeof useTaskCompletionMenu>

export function useTaskCompletionMenu(teamId: string) {
  const preference = useTaskCompletionPreference().data
  const { run } = useTaskCompletionAction(teamId)

  return {
    taskCompletion: preference?.supported ? { enabled: preference.enabled } : null,
    onTaskCompletion: (sessionId: string, action: TaskCompletionAction) =>
      void run(sessionId, action),
  }
}
