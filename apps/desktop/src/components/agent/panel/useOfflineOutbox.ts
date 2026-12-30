import { useEffect, useSyncExternalStore } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'

import { useStableCallback } from '../../../hooks/useStableCallback'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { hasOutbox, OUTBOX_KEY, refreshOutbox } from '../../../mexerica/files/keep-send'
import { useQueueCapabilities } from '../../../mexerica/queue/state'
import { toast } from '../../ui/toast'

import { announceTimelineChange } from './timelineEvents'

import type { PanelViewCtx } from './ctx'
import type {
  OutboxCommand,
  OutboxDelivered,
  OutboxItem,
} from '../../../../shared/mexerica/offline-outbox'

const offline = () => !navigator.onLine
const subscribe = (change: () => void) => {
  window.addEventListener('online', change)
  window.addEventListener('offline', change)

  return () => {
    window.removeEventListener('online', change)
    window.removeEventListener('offline', change)
  }
}
const empty: OutboxItem[] = []

/** What a composer may do with no connection: keep any send, or, on an older server, only text. */
export type OfflineComposer = {
  isOffline: boolean
  keeps?: 'all' | 'text'
}

/**
 * The messages this device keeps for the page on screen (MEP-725): one conversation's, or, on the
 * new conversation page, the first messages of the ones not started yet. The main process sends
 * them; this only shows them and passes on what their person asks.
 */
export function useOfflineOutbox(
  panel: Pick<
    PanelViewCtx,
    'activeTab' | 'refreshHistory' | 'setTabs' | 'switchingConversation' | 'teamId'
  >,
  userId: string | undefined,
  page: 'home' | 'conversation',
) {
  const tab = panel.switchingConversation ? null : panel.activeTab
  const { teamId } = panel
  const isOffline = useSyncExternalStore(subscribe, offline, () => false)
  const { offlineSend } = useQueueCapabilities()
  const own =
    page === 'home' ||
    Boolean(tab?.agentRuntime && !tab.unsaved && !tab.readOnly && !tab.foreign && !tab.slackThread)
  const location =
    userId && teamId && own && hasOutbox()
      ? { userId, teamId, sessionId: page === 'home' ? null : tab!.sessionId }
      : null
  const scope = useQuery(
    {
      queryKey: ['offline-draft-scope', userId],
      queryFn: () => window.api.mexericaAttachmentScope(userId!),
      enabled: Boolean(location),
      refetchInterval: 3000,
      networkMode: 'always',
      retry: false,
      gcTime: 0,
    },
    queryClient,
  )
  const key = [OUTBOX_KEY, scope.data, teamId, location?.sessionId]
  const list = useQuery(
    {
      queryKey: key,
      queryFn: () => window.api.mexericaOfflineOutbox(location!, { type: 'list' }, scope.data!),
      enabled: Boolean(location && scope.data),
      networkMode: 'always',
      // Close enough to follow a file going up; idle, it only notices what another window kept.
      refetchInterval: (query) => (query.state.data?.items.length ? 1000 : 3500),
      retry: false,
      gcTime: 0,
    },
    queryClient,
  )
  const command = useMutation(
    {
      mutationFn: (operation: OutboxCommand) =>
        window.api.mexericaOfflineOutbox(location!, operation, scope.data!),
      onSuccess: (response) => queryClient.setQueryData(key, response),
      onError: () => toast.error(t('Request failed.')),
      networkMode: 'always',
      retry: false,
    },
    queryClient,
  )
  const delivered = useStableCallback((payload: unknown) => {
    const { sessionId } = payload as OutboxDelivered

    void refreshOutbox()
    void panel.refreshHistory()
    // The server has the conversation now, even one this message opened.
    panel.setTabs((tabs) =>
      tabs.map((item) =>
        item.sessionId === sessionId && !item.stored ? { ...item, stored: true } : item,
      ),
    )
    announceTimelineChange(sessionId)
  })

  useEffect(() => {
    if (!hasOutbox()) return

    return window.api.onMexericaOutboxDelivered(delivered)
  }, [delivered])
  useEffect(() => {
    if (list.error instanceof Error && list.error.message.includes('Offline draft recovery failed'))
      toast.error(t('Request failed.'))
  }, [list.error])
  const keeps: OfflineComposer['keeps'] = !location
    ? undefined
    : offlineSend
      ? 'all'
      : page === 'conversation'
        ? 'text'
        : undefined

  return {
    isOffline,
    keeps,
    ready: !location || Boolean(scope.data && list.isSuccess),
    busy: command.isPending,
    items:
      location && scope.data && !scope.isError && !list.isError
        ? (list.data?.items ?? empty)
        : empty,
    retry: (id: string) => {
      if (location) command.mutate({ type: 'retry', id })
    },
    discard: (id: string) => {
      if (location) command.mutate({ type: 'discard', id })
    },
  }
}
