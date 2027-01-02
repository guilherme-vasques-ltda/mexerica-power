// A person's shortcuts to deliverables (MEP-2645). The server answers what each one shows now, or
// only that it is unavailable; the app keeps nothing of the original.
import { useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../../components/ui/toast'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { DRIVE_RECHECK_MS } from '../../drive/browser'
import { projectRequest as request } from '../project-bridge'

import { parseSummary } from './parse'
import { deliverableKeys, useDeliverableShortcutsEnabled } from './queries'

import type { DeliverableSummary } from './contract'

export type DeliverableShortcut = {
  id: string
  /** Absent when the person cannot open the original, for whatever reason. */
  target?: { item: DeliverableSummary; projectName: string }
}

export function parseShortcuts(value: unknown): DeliverableShortcut[] {
  const items = (value as { items?: unknown } | null)?.items

  return (Array.isArray(items) ? items : []).flatMap((entry: unknown) => {
    const row = entry as {
      id?: unknown
      available?: unknown
      item?: unknown
      project?: { name?: unknown }
    } | null

    if (typeof row?.id !== 'string') return []
    const item = row.available === true ? parseSummary(row.item) : null
    const projectName = row.project?.name

    return [
      {
        id: row.id,
        ...(item && typeof projectName === 'string' ? { target: { item, projectName } } : {}),
      },
    ]
  })
}

export function useShortcuts(teamId: string) {
  const enabled = useDeliverableShortcutsEnabled(teamId)
  const userId = useCurrentUser()?.id ?? ''
  const key = deliverableKeys.shortcuts(teamId, userId)
  const refresh = () => queryClient.invalidateQueries({ queryKey: key })
  const list = useQuery(
    {
      queryKey: key,
      queryFn: async () => parseShortcuts(await request(teamId, { kind: 'deliverableShortcuts' })),
      enabled: enabled && Boolean(userId),
      staleTime: 0,
      gcTime: 0,
      refetchInterval: DRIVE_RECHECK_MS,
    },
    queryClient,
  )
  const add = useMutation(
    {
      mutationFn: ({ projectId, id }: { projectId: string; id: string }) =>
        request(teamId, { kind: 'addDeliverableShortcut', projectId, deliverableId: id }),
      onSuccess: () => toast.success(t('Shortcut added to your Drive')),
      onError: (error) =>
        toast.apiError(t('Could not add the shortcut'), error, {
          fallback: t('Check your connection and try again.'),
        }),
      onSettled: refresh,
    },
    queryClient,
  )
  const remove = useMutation(
    {
      mutationFn: (shortcutId: string) =>
        request(teamId, { kind: 'removeDeliverableShortcut', shortcutId }),
      onSuccess: () => toast.success(t('Shortcut removed. The original stays in the project.')),
      onError: (error) =>
        toast.apiError(t('Could not remove the shortcut'), error, {
          fallback: t('Check your connection and try again.'),
        }),
      onSettled: refresh,
    },
    queryClient,
  )

  return {
    enabled,
    list,
    /** Nothing while a check fails: what it showed may no longer be the person's to see. */
    items: enabled && !list.isError ? (list.data ?? []) : [],
    add,
    remove,
    busy: add.isPending || remove.isPending,
  }
}
