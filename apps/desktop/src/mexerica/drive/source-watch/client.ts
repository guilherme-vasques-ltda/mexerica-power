import { queryOptions, useQuery } from '@tanstack/react-query'

import { queryClient } from '../../../lib/query/client'
import { queryKeys } from '../../../lib/query/keys'

import { driveSourceWatchesEnabled, listDocuments, request } from '../client'

import type { SourceWatchOperation, WatchEntry, WatchView } from './contract'

export const watchList = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: queryKeys.driveSourceWatches(teamId, userId),
    queryFn: async () =>
      (await request<{ watches: WatchEntry[] }>(teamId, { kind: 'sourceWatches' })).watches,
  })

export const watchDetail = (teamId: string, userId: string, id: string) =>
  queryOptions({
    queryKey: [...queryKeys.driveSourceWatches(teamId, userId), id],
    queryFn: () => request<WatchView>(teamId, { kind: 'sourceWatch', id }),
    enabled: Boolean(id),
    staleTime: 0,
    gcTime: 0,
  })

export const watchDocuments = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: queryKeys.driveWatchDocuments(teamId, userId),
    queryFn: async () =>
      (await listDocuments(teamId)).filter(
        (doc) =>
          doc.scope === 'personal' &&
          doc.ownerId === userId &&
          doc.canManage &&
          !doc.archived &&
          doc.publishedVersion == null,
      ),
  })

export function useSourceWatchAvailability(teamId: string, userId: string) {
  return (
    useQuery(
      {
        queryKey: [...queryKeys.team(teamId), 'drive', userId, 'source-watch-capability'],
        queryFn: driveSourceWatchesEnabled,
        enabled: Boolean(userId) && typeof globalThis.window?.api?.mexericaDrive === 'function',
        staleTime: 300_000,
        retry: false,
      },
      queryClient,
    ).data === true
  )
}

export function updateWatch(
  teamId: string,
  op: Exclude<SourceWatchOperation, { kind: 'sourceWatches' | 'sourceWatch' }>,
) {
  return request<WatchView | { ok: true } | { version: number }>(teamId, op)
}
