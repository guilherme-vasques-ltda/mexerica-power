import { queryOptions, useQuery } from '@tanstack/react-query'

import { queryKeys } from '../../lib/query/keys'
import { askHome, HomeError } from '../home/client'

const workCountKeys = [
  'reportedDoneInMonth',
  'fromBeforeMonth',
  'createdInMonth',
  'createdInMonthDoneNow',
  'direct',
  'delegated',
  'helpRecorded',
  'helpUnknown',
  'unknownAuthor',
] as const

type Counts = Record<(typeof workCountKeys)[number], number>
type Cost = { knownUsd: number; priced: number; unpriced: number }
export type WorkUsageReport = {
  asOf: string
  zone: string
  bots: { id: string; label: string }[]
  counts: Counts | null
  cost: Cost | null
}

export function useWorkUsageOffered(teamId: string | undefined, userId: string) {
  const check = useQuery({
    queryKey: queryKeys.workUsage(teamId ?? '', userId, 'available'),
    queryFn: async () => {
      try {
        const value = (await askHome(teamId ?? '', { kind: 'capabilities' })) as {
          workUsage?: unknown
        } | null

        return value?.workUsage === 1
      } catch (error) {
        if (error instanceof HomeError && [403, 404].includes(error.status)) return false
        throw error
      }
    },
    enabled: Boolean(teamId && userId && typeof window.api?.mexericaHome === 'function'),
    staleTime: 60_000,
  })

  return !check.isError && check.data === true
}

function checkedReport(value: unknown): WorkUsageReport {
  const data = value as WorkUsageReport | null
  const number = (item: unknown) => Number.isFinite(item) && Number(item) >= 0
  const count = (item: unknown) => number(item) && Number.isSafeInteger(item)

  if (
    !data ||
    typeof data.asOf !== 'string' ||
    !Number.isFinite(Date.parse(data.asOf)) ||
    typeof data.zone !== 'string' ||
    !Array.isArray(data.bots) ||
    data.bots.some((bot) => typeof bot?.id !== 'string' || typeof bot.label !== 'string') ||
    (data.counts !== null && !workCountKeys.every((key) => count(data.counts?.[key]))) ||
    (data.cost !== null &&
      !(number(data.cost?.knownUsd) && count(data.cost?.priced) && count(data.cost?.unpriced)))
  )
    throw new HomeError('Unexpected work usage response', 0)

  return data
}

export const workUsageQuery = (
  teamId: string,
  userId: string,
  month: string,
  zone: string,
  author?: string,
) =>
  queryOptions({
    queryKey: queryKeys.workUsage(teamId, userId, month, zone, author),
    queryFn: async () => {
      try {
        return checkedReport(await askHome(teamId, { kind: 'workUsage', month, zone, author }))
      } catch (error) {
        if (error instanceof HomeError && [403, 404].includes(error.status)) return null
        throw error
      }
    },
    gcTime: 0,
    staleTime: 0,
    refetchInterval: 300_000,
  })
