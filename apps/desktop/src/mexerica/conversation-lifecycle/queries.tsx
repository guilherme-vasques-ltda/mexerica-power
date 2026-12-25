import { queryOptions, useMutation, useQuery } from '@tanstack/react-query'
import { useCallback, useState } from 'react'

import { api } from '../../api'
import { removeChat } from '../../components/sidebar/agentSessions'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { archiveChat as archiveChatRequest } from '../../lib/archiveChat'
import { announceChatArchived } from '../../lib/chatArchiveEvents'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { ArchiveLifecycleDialog } from './ArchiveLifecycleDialog'
import { useConversationLifecycleEnabled } from './preference'
import { withLifecycle } from './sharedListing'

import type { AgentConversation } from '../../api/agent-types'
import type {
  ConversationLifecycle,
  ConversationLifecycleChange,
  ConversationLifecycleStatus,
} from './contract'
import type { ReactNode } from 'react'

export const conversationLifecycleKey = (teamId: string, sessionId: string) =>
  [...queryKeys.team(teamId), 'conversation-lifecycle', sessionId] as const

export const conversationLifecycleQuery = (
  teamId: string,
  sessionId: string,
  read: (
    sessionId: string,
    teamId?: string,
    taskCompletion?: boolean,
  ) => Promise<ConversationLifecycleStatus> = api.agentGetConversationLifecycle,
  taskCompletion = false,
) =>
  queryOptions({
    queryKey: taskCompletion
      ? [...conversationLifecycleKey(teamId, sessionId), 'task-completion']
      : conversationLifecycleKey(teamId, sessionId),
    queryFn: () => (taskCompletion ? read(sessionId, teamId, true) : read(sessionId, teamId)),
    staleTime: 0,
  })

/** Reads the lifecycle and what still automates the conversation (for the archive warning). */
export function useConversationLifecycleStatus(
  teamId: string,
  sessionId: string | undefined,
  taskCompletion?: boolean,
) {
  return useQuery(
    {
      ...conversationLifecycleQuery(teamId, sessionId ?? '', undefined, taskCompletion),
      enabled: Boolean(sessionId),
    },
    queryClient,
  )
}

/** PUT /agent/conversations/:sessionId/lifecycle, refreshing every listed lifecycle variant. */
export function useSetConversationLifecycle(teamId: string) {
  return useMutation(
    {
      mutationFn: ({
        sessionId,
        change,
      }: {
        sessionId: string
        change: ConversationLifecycleChange
      }) => api.agentSetConversationLifecycle(sessionId, change, teamId),
      onSuccess: (result, { sessionId }) => {
        queryClient.setQueriesData<AgentConversation[]>(
          { queryKey: queryKeys.agentSessions(teamId) },
          (rows) =>
            rows?.map((row) =>
              row.sessionId === sessionId ? withLifecycle(row, result.lifecycle) : row,
            ),
        )
        void queryClient.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
        void queryClient.invalidateQueries({
          queryKey: conversationLifecycleKey(teamId, sessionId),
        })
      },
    },
    queryClient,
  )
}

/** Changes one conversation's lifecycle; a failure is shown and returns null. */
export function useConversationLifecycleActions(teamId: string) {
  const mutation = useSetConversationLifecycle(teamId)
  const setState = useCallback(
    async (
      sessionId: string,
      change: ConversationLifecycleChange,
    ): Promise<ConversationLifecycle | null> => {
      try {
        const result = await mutation.mutateAsync({ sessionId, change })

        return result.lifecycle
      } catch (err) {
        toast.apiError(t('Could not change the conversation'), err)

        return null
      }
    },
    [mutation],
  )

  return { setState, pending: mutation.isPending }
}

/** Archives a conversation, drops it from the lists and tells every surface (tabs included). */
export function useArchiveConversation(teamId: string) {
  return useCallback(
    async (sessionId: string) => {
      const result = await archiveChatRequest(sessionId, teamId)

      await removeChat(queryClient, teamId, sessionId)
      announceChatArchived({ sessionId, teamId })

      return result
    },
    [teamId],
  )
}

/**
 * Checks for active Loops and routines before archiving. With any, asks whether to archive
 * anyway or mark Done for now; an older server or a failed read archives as it always did.
 */
export function useConversationArchiveGate(
  teamId: string,
  archive?: (sessionId: string) => Promise<unknown>,
): { requestArchive: (sessionId: string) => Promise<void>; dialog: ReactNode } {
  const enabled = useConversationLifecycleEnabled()
  const defaultArchive = useArchiveConversation(teamId)
  const perform = archive ?? defaultArchive
  const { setState } = useConversationLifecycleActions(teamId)
  const [warning, setWarning] = useState<{ sessionId: string; count: number } | null>(null)

  const requestArchive = useCallback(
    async (sessionId: string) => {
      if (!enabled) {
        await perform(sessionId)

        return
      }
      let count = 0

      try {
        const status = await queryClient.fetchQuery({
          ...conversationLifecycleQuery(teamId, sessionId),
          staleTime: 0,
        })

        count = (status.activeAutomations?.loops ?? 0) + (status.activeAutomations?.triggers ?? 0)
      } catch {
        // An older server has no lifecycle route: archive as before.
      }
      if (count > 0) {
        setWarning({ sessionId, count })

        return
      }
      await perform(sessionId)
    },
    [enabled, perform, teamId],
  )

  const dialog = warning ? (
    <ArchiveLifecycleDialog
      count={warning.count}
      onClose={() => setWarning(null)}
      onDoneForNow={() => {
        const { sessionId } = warning

        setWarning(null)
        void setState(sessionId, { state: 'settled' })
      }}
      onArchive={() => {
        const { sessionId } = warning

        setWarning(null)
        void perform(sessionId)
      }}
    />
  ) : null

  return { requestArchive, dialog }
}
