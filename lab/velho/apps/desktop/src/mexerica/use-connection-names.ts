import { useMutation, useQueries } from '@tanstack/react-query'

import { api } from '../api'
import { atlasError, parseAtlasError } from '../api/errors'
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

/** Why a rename was refused, in the app's language, for the refusals the names API has. */
function connectionRenameText(err: unknown): string | undefined {
  switch (connectionRenameError(err)) {
    case 'unavailable':
      return t('This name is already in use.')
    case 'invalid':
      return t('Use a name of 1 to 64 characters.')
    case 'stale':
      return t('This connection changed in the meantime. Try again.')
    case undefined:
      return undefined
  }
}

/** A refused rename with its reason in the app's language; any other failure as it came. */
export function connectionRenameRefusal(err: unknown): unknown {
  const message = connectionRenameText(err)

  return message ? atlasError({ ...parseAtlasError(err), message }) : err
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
      }) =>
        api.atlasRenameConnection(target, change).catch((err: unknown) => {
          throw connectionRenameRefusal(err)
        }),
      // The name field on a connector's page says it too: with the same words, it is one message.
      onError: (err) => toast.apiError(t('Could not rename connection'), err),
      onSettled: () => refreshConnectionNames(teamId),
    },
    queryClient,
  )
}
