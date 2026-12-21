import { queryOptions, useQuery } from '@tanstack/react-query'

import { activeReserve, parseAccountReserve } from '../../../shared/mexerica/voice/voice-reserve'
import { queryClient } from '../../lib/query/client'

import { voiceKey } from './use-voice'
import { currentVoiceToTextAccount } from './voice-to-text'

import type {
  ReserveArea,
  ReserveChange,
  VoiceReserve,
} from '../../../shared/mexerica/voice/voice-reserve'

const reserveKey = (userId: string, area: ReserveArea) => [
  ...voiceKey(userId),
  'reserve',
  area,
  currentVoiceToTextAccount(userId),
]
const reserveQuery = <A extends ReserveArea>(userId: string, area: A) =>
  queryOptions({
    queryKey: reserveKey(userId, area),
    queryFn: async () => {
      const account = currentVoiceToTextAccount(userId)

      if (!account) throw new Error('Not signed in')
      const result = parseAccountReserve(area, await window.api.mexericaVoiceReserve(area, account))

      if (!result) throw new Error('Unreadable voice reserve')

      return result
    },
  })

export function useAccountReserve<A extends ReserveArea>(
  userId: string,
  area: A,
  enabled: boolean,
) {
  return useQuery(
    { ...reserveQuery(userId, area), enabled: enabled && Boolean(userId) },
    queryClient,
  )
}

export async function saveAccountReserve<A extends ReserveArea>(
  userId: string,
  area: A,
  value: ReserveChange<A>['value'],
  revision: string,
) {
  const account = currentVoiceToTextAccount(userId)

  if (!account) throw new Error('Not signed in')
  const key = reserveKey(userId, area)

  try {
    const result = parseAccountReserve(
      area,
      await window.api.mexericaSaveVoiceReserve(area, value, revision, account),
    )

    if (!result) throw new Error('Unreadable voice reserve')
    queryClient.setQueryData(key, result)
  } finally {
    void queryClient.invalidateQueries({ queryKey: key })
  }
}

export async function accountReserveFor<A extends ReserveArea>(
  userId: string,
  area: A,
  offer: VoiceReserve | undefined,
  provider: string,
) {
  if (!offer?.[area]?.primary.some((primary) => primary === provider)) return
  const result = await queryClient
    .fetchQuery({ ...reserveQuery(userId, area), staleTime: 0 })
    .catch(() => null)

  return activeReserve(area, offer, result ?? undefined, provider)
}

export async function clearAccountReserveOnPrimaryChange(userId: string, area: ReserveArea) {
  const account = currentVoiceToTextAccount(userId)
  const saved = await queryClient.fetchQuery({ ...reserveQuery(userId, area), staleTime: 0 })

  if (!account || account !== currentVoiceToTextAccount(userId))
    throw new Error('The account changed')
  if (saved.value) await saveAccountReserve(userId, area, null, saved.revision)
}
