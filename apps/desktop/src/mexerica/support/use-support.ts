import { useQuery } from '@tanstack/react-query'

import { queryClient } from '../../lib/query/client'

import type { SupportReport } from '../../../shared/mexerica/support'

const HOUR = 60 * 60 * 1000

/** A sent report the team has not resolved yet: the card asks about it at most once an hour. */
const following = (report: SupportReport | undefined) =>
  report?.status === 'sent' && report.progress !== undefined && report.progress.state !== 'resolved'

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

/** How a report card reads its report: a sent one at most once an hour, never on focus. */
export const supportReportQuery = (id: string, enabled: boolean) => ({
  queryKey: reportKey(id),
  queryFn: () => window.api.mexericaSupportReport(id),
  enabled,
  retry: false,
  refetchInterval: (query: { state: { data?: SupportReport } }) =>
    following(query.state.data) ? HOUR : false,
  staleTime: (query: { state: { data?: SupportReport } }) =>
    following(query.state.data) ? HOUR : 0,
  gcTime: HOUR,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
})

export function useSupportReport(id: string, enabled: boolean) {
  return useQuery(supportReportQuery(id, enabled), queryClient)
}
