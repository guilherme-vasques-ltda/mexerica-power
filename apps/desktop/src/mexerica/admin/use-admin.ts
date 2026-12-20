import { useInfiniteQuery, useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'

import type {
  AccountOrder,
  AccountSort,
  AdminOp,
  AdminResults,
  AuditEntry,
  FinopsRange,
  TicketStatus,
} from './contract'

const ACCESS_MS = 5 * 60 * 1000
const FIGURES_MS = 60 * 1000

const read = <T>(op: AdminOp) => window.api.mexericaAdmin(op) as Promise<T>

/**
 * Whether the signed-in person is an admin of this server, checked again every 5 minutes; the
 * server itself checks the membership on every request. Off until the server says yes.
 */
export function useAdminAccess(): boolean {
  const user = useCurrentUser()

  return (
    useQuery(
      {
        queryKey: ['user', user?.id, 'mexerica-admin', 'session'] as const,
        queryFn: () => read<boolean>({ kind: 'session' }),
        staleTime: ACCESS_MS,
        refetchInterval: ACCESS_MS,
        retry: false,
        enabled: Boolean(user?.id),
      },
      queryClient,
    ).data === true
  )
}

function useAdminRead<T>(op: AdminOp, enabled = true) {
  const user = useCurrentUser()

  return useQuery<T>(
    {
      queryKey: ['user', user?.id, 'mexerica-admin', op] as const,
      queryFn: () => read<T>(op),
      staleTime: FIGURES_MS,
      retry: false,
      enabled: Boolean(user?.id) && enabled,
    },
    queryClient,
  )
}

export const useAdminSummary = () => useAdminRead<AdminResults['summary']>({ kind: 'summary' })
export const useAdminOverview = () => useAdminRead<AdminResults['overview']>({ kind: 'overview' })
export const useAdminUsage = (month?: string) =>
  useAdminRead<AdminResults['usage']>({ kind: 'usage', month })
export const useAdminMetering = (month?: string) =>
  useAdminRead<AdminResults['metering']>({ kind: 'metering', month })
export const useAdminFinops = (range: FinopsRange) =>
  useAdminRead<AdminResults['finops']>({ kind: 'finops', range })
export const useAdminPerson = (userId: string | null) =>
  useAdminRead<AdminResults['person']>({ kind: 'person', userId: userId ?? '' }, Boolean(userId))

export function useAdminAudit() {
  const user = useCurrentUser()

  return useInfiniteQuery(
    {
      queryKey: ['user', user?.id, 'mexerica-admin', 'audit'] as const,
      queryFn: ({ pageParam }) => read<AuditEntry[]>({ kind: 'audit', before: pageParam }),
      initialPageParam: undefined as string | undefined,
      getNextPageParam: (page) => (page.length >= 50 ? page.at(-1)?.id : undefined),
      staleTime: FIGURES_MS,
      retry: false,
      enabled: Boolean(user?.id),
    },
    queryClient,
  )
}

/** The accounts of this server, a page at a time; a new search or order starts again at the first. */
export function useAdminAccounts(search: { q: string; sort: AccountSort; order: AccountOrder }) {
  const user = useCurrentUser()

  return useInfiniteQuery(
    {
      queryKey: ['user', user?.id, 'mexerica-admin', 'accounts', search] as const,
      queryFn: ({ pageParam }) =>
        read<AdminResults['accounts']>({ kind: 'accounts', ...search, cursor: pageParam }),
      initialPageParam: undefined as string | undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
      staleTime: FIGURES_MS,
      retry: false,
      enabled: Boolean(user?.id),
    },
    queryClient,
  )
}

/** The reports people sent, newest first, a page at a time; another state starts again. */
export function useAdminTickets(status: TicketStatus | undefined) {
  const user = useCurrentUser()

  return useInfiniteQuery(
    {
      queryKey: ['user', user?.id, 'mexerica-admin', 'tickets', status ?? 'all'] as const,
      queryFn: ({ pageParam }) =>
        read<AdminResults['tickets']>({ kind: 'tickets', status, before: pageParam }),
      initialPageParam: undefined as string | undefined,
      getNextPageParam: (page) => page.next ?? undefined,
      staleTime: FIGURES_MS,
      retry: false,
      enabled: Boolean(user?.id),
    },
    queryClient,
  )
}

export const useAdminXBot = () => useAdminRead<AdminResults['xBot']>({ kind: 'xBot' })

/** Moves a report to another state, then reads every list again. */
export async function moveTicket(id: string, status: TicketStatus, fixedIn?: string) {
  await window.api.mexericaAdminTicketStatus(id, status, fixedIn)
  await queryClient.invalidateQueries({ queryKey: ['user'], predicate: isTicketQuery })
}

const isTicketQuery = (query: { queryKey: readonly unknown[] }) =>
  query.queryKey[2] === 'mexerica-admin' && query.queryKey[3] === 'tickets'
