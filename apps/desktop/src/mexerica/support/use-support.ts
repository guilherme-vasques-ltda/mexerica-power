import { useQuery } from '@tanstack/react-query'

import { queryClient } from '../../lib/query/client'

export const reportKey = (id: string) => ['mexerica', 'support', 'report', id]

export function useSupportCapabilities() {
  return useQuery(
    {
      queryKey: ['mexerica', 'support', 'capabilities'],
      queryFn: () => window.api.mexericaSupportCapabilities(),
      staleTime: 5 * 60 * 1000,
    },
    queryClient,
  ).data
}

export function useSupportFacts() {
  return useQuery(
    {
      queryKey: ['mexerica', 'support', 'facts'],
      queryFn: () => window.api.mexericaSupportFacts(),
      staleTime: Infinity,
    },
    queryClient,
  ).data
}

export function useSupportReport(id: string, enabled: boolean) {
  return useQuery(
    {
      queryKey: reportKey(id),
      queryFn: () => window.api.mexericaSupportReport(id),
      enabled,
      retry: false,
    },
    queryClient,
  )
}
