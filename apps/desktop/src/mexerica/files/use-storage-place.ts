import { useMutation, useQuery } from '@tanstack/react-query'

import { parseAtlasError } from '../../api/errors'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { DEVICE_OFF } from './places'

import type { StoragePlaceOp } from './places'

const POLL_MS = 3000

const placeKey = (teamId: string) => [...queryKeys.team(teamId), 'mexerica-storage-place'] as const

/** A file kept on the person's computer, asked for while that computer is off. */
export const deviceOff = (error: unknown) => parseAtlasError(error).code === DEVICE_OFF

/** Says so plainly, not as a failure: the file is there and opens once the computer is on. */
export function toastDeviceOff() {
  toast.info(
    t('This file is on your computer'),
    t('Turn on Mexerica on your computer to open it here.'),
  )
}

/** Where the person's new files go in the team, and their latest moves, read while one runs. */
export function useStoragePlace(teamId: string, enabled: boolean) {
  const connection = useQuery(
    {
      queryKey: [...placeKey(teamId), 'connection'] as const,
      queryFn: () => window.api.mexericaStoragePlace(teamId, { kind: 'connection' }),
      enabled,
    },
    queryClient,
  )
  const moves = useQuery(
    {
      queryKey: [...placeKey(teamId), 'moves'] as const,
      queryFn: () => window.api.mexericaStoragePlace(teamId, { kind: 'moves' }),
      enabled,
      refetchInterval: (query) => {
        const state = query.state.data?.[0]?.state

        return state === 'copying' || state === 'cleaning' ? POLL_MS : false
      },
    },
    queryClient,
  )

  return {
    connection: connection.data ?? null,
    move: moves.data?.[0] ?? null,
    ready: moves.isSuccess && connection.isSuccess,
  }
}

export function useStoragePlaceChange(teamId: string) {
  return useMutation(
    {
      mutationFn: (op: StoragePlaceOp) => window.api.mexericaStoragePlace(teamId, op),
      onError: (err) => toast.apiError(t('Could not change where your files are'), err),
      onSettled: () => queryClient.invalidateQueries({ queryKey: placeKey(teamId) }),
    },
    queryClient,
  )
}

/** The connect page: the person's bucket and the services this server lets them pick. */
export function useConnectPage(teamId: string) {
  return useQuery(
    {
      queryKey: [...placeKey(teamId), 'connect'] as const,
      queryFn: () => window.api.mexericaStoragePlace(teamId, { kind: 'connectPage' }),
    },
    queryClient,
  )
}

/** Tests and saves, or removes, the person's bucket; every reader of the place refreshes after. */
export function useConnectChange(teamId: string) {
  return useMutation(
    {
      mutationFn: (op: Extract<StoragePlaceOp, { kind: 'connect' | 'disconnect' }>) =>
        window.api.mexericaStoragePlace(teamId, op),
      onSettled: () => queryClient.invalidateQueries({ queryKey: placeKey(teamId) }),
    },
    queryClient,
  )
}
