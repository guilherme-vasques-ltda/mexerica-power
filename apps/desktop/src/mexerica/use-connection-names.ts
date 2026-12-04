import { useMutation, useQueries } from '@tanstack/react-query'

import { api } from '../api'
import { toast } from '../components/ui/toast'
import { t } from '../i18n'
import { queryClient } from '../lib/query/client'
import { queryKeys } from '../lib/query/keys'

import { connectionRenameError } from './connection-names'

import type {
  ConnectionNameTarget,
  ConnectionRenameChange,
  NamedConnection,
} from './connection-names'

export type ConnectionNameEntry = NamedConnection & { target: ConnectionNameTarget }

const namesKey = (teamId: string) => [...queryKeys.team(teamId), 'connection-names'] as const

const targetKey = (teamId: string, target: ConnectionNameTarget, ids: string) =>
  [
    ...namesKey(teamId),
    target.kind,
    target.kind === 'mcp' ? '' : target.service,
    target.kind === 'team' ? target.space : '',
    ids,
  ] as const

export function refreshConnectionNames(teamId: string) {
  return queryClient.invalidateQueries({ queryKey: namesKey(teamId) })
}

/**
 * Names and numbers for the given connection lists, by connection id. Null while loading, when
 * the server has no names API, or when a read fails: the caller then shows its usual label.
 * `connectionIds` are the ids on screen; a new or removed connection reads the names again,
 * since the server numbers connections when it first sees more than one.
 */
export function useConnectionNames(
  teamId: string | undefined,
  targets: readonly ConnectionNameTarget[],
  connectionIds: readonly string[],
): Map<string, ConnectionNameEntry> | null {
  const ids = connectionIds.toSorted((a, b) => a.localeCompare(b)).join(',')
  const results = useQueries(
    {
      queries: targets.map((target) => ({
        queryKey: targetKey(teamId ?? '', target, ids),
        queryFn: () => api.atlasConnectionNames(target),
        enabled: Boolean(teamId),
      })),
    },
    queryClient,
  )

  if (!teamId || targets.length === 0) return null
  const names = new Map<string, ConnectionNameEntry>()
  let any = false

  results.forEach((result, index) => {
    if (!result.data) return
    any = true
    for (const row of result.data) names.set(row.id, { ...row, target: targets[index] })
  })

  return any ? names : null
}

export function useConnectionRename(teamId: string) {
  return useMutation(
    {
      mutationFn: ({
        target,
        change,
      }: {
        target: ConnectionNameTarget
        change: ConnectionRenameChange
      }) => api.atlasRenameConnection(target, change),
      onError: (err) => {
        const reason = connectionRenameError(err)

        if (reason === 'unavailable') {
          toast.error(t('Could not rename connection'), t('This name is already in use.'))
        } else if (reason === 'invalid') {
          toast.error(t('Could not rename connection'), t('Use a name of 1 to 64 characters.'))
        } else if (reason === 'stale') {
          toast.error(
            t('Could not rename connection'),
            t('This connection changed in the meantime. Try again.'),
          )
        } else {
          toast.apiError(t('Could not rename connection'), err)
        }
      },
      onSettled: () => refreshConnectionNames(teamId),
    },
    queryClient,
  )
}
