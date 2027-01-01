import { useQuery } from '@tanstack/react-query'

import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import type { Comparison, ComparisonBotRef } from '../../../shared/mexerica/instruction-compare'

export const comparisonKey = (teamId: string, sessionId: string, id?: string) =>
  [...queryKeys.team(teamId), 'instruction-compare', sessionId, ...(id ? [id] : [])] as const

export const compareOfferedKey = (teamId: string) =>
  [...queryKeys.team(teamId), 'instruction-compare-offer'] as const

export const useInstructionCompareOffered = (teamId: string) =>
  useQuery(
    {
      queryKey: compareOfferedKey(teamId),
      queryFn: () => window.api.mexericaInstructionCompareOffered(),
      retry: false,
    },
    queryClient,
  ).data === true

export const useComparisonOffer = (
  { teamId, sessionId }: ComparisonBotRef,
  enabled: boolean,
  saves: number,
) =>
  useQuery(
    {
      queryKey: [...comparisonKey(teamId, sessionId), 'offer', saves],
      queryFn: () => window.api.mexericaInstructionComparisons({ teamId, sessionId }),
      enabled,
      retry: false,
      staleTime: 0,
      gcTime: 0,
    },
    queryClient,
  )

export const useInstructionComparison = (
  { teamId, sessionId }: ComparisonBotRef,
  id: string | undefined,
  initial: Comparison | undefined,
) =>
  useQuery(
    {
      queryKey: comparisonKey(teamId, sessionId, id),
      queryFn: () => window.api.mexericaInstructionComparison({ teamId, sessionId, id: id ?? '' }),
      enabled: Boolean(id),
      initialData: initial && initial.id === id ? initial : undefined,
      staleTime: 0,
      gcTime: 0,
      retry: false,
      refetchInterval: ({ state }) => (state.data?.status === 'running' ? 1000 : false),
    },
    queryClient,
  )

export const putInstructionComparison = (teamId: string, sessionId: string, item: Comparison) =>
  queryClient.setQueryData(comparisonKey(teamId, sessionId, item.id), item)
