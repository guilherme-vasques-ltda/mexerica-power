import { useEffect, useSyncExternalStore } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'

import { useStableCallback } from '../../../hooks/useStableCallback'
import { t } from '../../../i18n'
import { runtimeAllows } from '../../../lib/runtimeExecution'
import { queryClient } from '../../../lib/query/client'
import { toast } from '../../ui/toast'

import type { PanelViewCtx } from './ctx'
import type { OutboxCommand, OutboxItem } from '../../../mexerica/files/offline-outbox'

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

export function useOfflineOutbox(panel: PanelViewCtx, userId: string | undefined) {
  const tab = panel.switchingConversation ? null : panel.activeTab
  const { teamId } = panel
  const isOffline = useSyncExternalStore(subscribe, offline, () => false)
  const location =
    userId &&
    teamId &&
    tab?.agentRuntime &&
    !tab.unsaved &&
    !tab.readOnly &&
    !tab.foreign &&
    !tab.slackThread &&
    typeof window !== 'undefined' &&
    typeof window.api?.mexericaOfflineOutbox === 'function'
      ? { userId, teamId, sessionId: tab.sessionId }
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
  const key = ['offline-draft', scope.data, teamId, tab?.sessionId]
  const list = useQuery(
    {
      queryKey: key,
      queryFn: () => window.api.mexericaOfflineOutbox(location!, { type: 'list' }, scope.data!),
      enabled: Boolean(location && scope.data),
      networkMode: 'always',
      refetchInterval: 3500,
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
      networkMode: 'always',
      retry: false,
    },
    queryClient,
  )

  useEffect(() => {
    if (list.error instanceof Error && list.error.message.includes('Offline draft recovery failed'))
      toast.error(t('Request failed.'))
  }, [list.error])
  const ready = Boolean(
    location && !isOffline && tab && !tab.streaming && runtimeAllows(tab.runtimeState, 'reply'),
  )
  const head = list.data?.items[0]
  const tryHead = useStableCallback(async (item: OutboxItem) => {
    if (!location || isOffline || command.isPending || item.id !== head?.id) return
    if (item.state === 'unconfirmed') {
      await command.mutateAsync({ type: 'reconcile', id: item.id }).catch(() => {})

      return
    }
    if (!ready || !tab) return
    const result = await command.mutateAsync({ type: 'claim', id: item.id }).catch(() => null)
    const claim = result?.claimed

    if (claim)
      await panel.dispatchTurn(tab.id, claim.item.text, [], undefined, undefined, undefined, {
        id: claim.item.id,
        scope: claim.scope,
        sessionId: location.sessionId,
      })
  })

  useEffect(() => {
    if (ready && head?.state === 'offline') void tryHead(head)
    if (!isOffline && head?.state === 'unconfirmed') {
      const timer = setInterval(() => void tryHead(head), 5000)

      return () => clearInterval(timer)
    }
  }, [head?.id, head?.state, ready, isOffline, tryHead])

  return {
    isOffline,
    busy: command.isPending,
    items:
      location && scope.data && !scope.isError && !list.isError
        ? (list.data?.items ?? empty)
        : empty,
    canQueue: Boolean(location && scope.data && list.isSuccess),
    async queue(text: string) {
      if (!location || !isOffline || command.isPending) return false
      try {
        await command.mutateAsync({ type: 'enqueue', text })

        return true
      } catch {
        toast.error(t('Message not sent'))

        return false
      }
    },
    tryHead,
    discard(id: string) {
      if (location) command.mutate({ type: 'discard', id })
    },
  }
}
