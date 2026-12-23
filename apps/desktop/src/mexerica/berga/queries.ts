import {
  infiniteQueryOptions,
  queryOptions,
  useInfiniteQuery,
  useQuery,
} from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { locale } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import {
  bergaCapabilities,
  openBergaChat,
  readAttention,
  readAutopilotAudit,
  readAutopilotProposals,
  readAutopilotRules,
  readAutopilotSettings,
  readRoute,
  readTower,
} from './client'
import { readBrief } from './client-brief'
import { mergePages, pendingDecisions } from './tower-model'

/** Every BERGA read is the viewer's own: under the team and the person, never shared between them. */
export const bergaKeys = {
  all: (teamId: string, userId: string) => [...queryKeys.team(teamId), 'berga', userId] as const,
  capabilities: (teamId: string, userId: string) =>
    [...bergaKeys.all(teamId, userId), 'capabilities'] as const,
  tower: (teamId: string, userId: string) => [...bergaKeys.all(teamId, userId), 'tower'] as const,
  attention: (teamId: string, userId: string) =>
    [...bergaKeys.all(teamId, userId), 'attention'] as const,
  brief: (teamId: string, userId: string) => [...bergaKeys.all(teamId, userId), 'brief'] as const,
  route: (teamId: string, userId: string, botId: string) =>
    [...bergaKeys.all(teamId, userId), 'route', botId] as const,
  autopilot: (teamId: string, userId: string) =>
    [...bergaKeys.all(teamId, userId), 'autopilot'] as const,
  autopilotSettings: (teamId: string, userId: string) =>
    [...bergaKeys.all(teamId, userId), 'autopilot-settings'] as const,
  autopilotAudit: (teamId: string, userId: string) =>
    [...bergaKeys.all(teamId, userId), 'autopilot-audit'] as const,
  autopilotRules: (teamId: string, userId: string) =>
    [...bergaKeys.all(teamId, userId), 'autopilot-rules'] as const,
}

const POLL_MS = 30_000

export const bergaCapabilitiesQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: bergaKeys.capabilities(teamId, userId),
    queryFn: () => bergaCapabilities(teamId),
    staleTime: 300_000,
    refetchInterval: 300_000,
    retry: false,
  })

export const towerQuery = (teamId: string, userId: string) =>
  infiniteQueryOptions({
    queryKey: bergaKeys.tower(teamId, userId),
    queryFn: ({ pageParam }) => readTower(teamId, pageParam || undefined),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: POLL_MS,
  })

export const attentionQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: bergaKeys.attention(teamId, userId),
    queryFn: () => readAttention(teamId),
    refetchInterval: POLL_MS,
    // A failure is read again at the next poll; the Inbox keeps what it shows meanwhile.
    retry: false,
  })

export const briefQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: bergaKeys.brief(teamId, userId),
    queryFn: () => readBrief(teamId),
    refetchInterval: 60_000,
  })

export const routeQuery = (teamId: string, userId: string, botId: string) =>
  queryOptions({
    queryKey: bergaKeys.route(teamId, userId, botId),
    queryFn: () => readRoute(teamId, botId),
  })

export const autopilotProposalsQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: bergaKeys.autopilot(teamId, userId),
    queryFn: () => readAutopilotProposals(teamId),
    refetchInterval: 60_000,
    retry: false,
  })

export const autopilotSettingsQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: bergaKeys.autopilotSettings(teamId, userId),
    queryFn: () => readAutopilotSettings(teamId),
    refetchInterval: 60_000,
    retry: false,
  })

export const autopilotAuditQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: bergaKeys.autopilotAudit(teamId, userId),
    queryFn: () => readAutopilotAudit(teamId),
    refetchInterval: 60_000,
    retry: false,
  })

export const autopilotRulesQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: bergaKeys.autopilotRules(teamId, userId),
    queryFn: () => readAutopilotRules(teamId),
    staleTime: 0,
    refetchInterval: 60_000,
    retry: false,
  })

/** Whether a notice may interrupt now, and whether focus holds the rest, for the rail's mark. */
export function useBergaAttention(teamId: string, userId: string, enabled: boolean) {
  const brief = useQuery({ ...briefQuery(teamId, userId), enabled }, queryClient)

  return {
    urgent: enabled && brief.data?.interrupt === true,
    focus: enabled && brief.data?.preferences.focus === true,
  }
}

/** How many requests wait on the person's decision, read from the tower's own cached pages. */
export function useBergaPending(teamId: string, userId: string, enabled: boolean): number {
  const tower = useInfiniteQuery(
    {
      ...towerQuery(teamId, userId),
      enabled,
      select: (data) => pendingDecisions(mergePages(data.pages)),
    },
    queryClient,
  )

  return enabled && !tower.isError ? (tower.data ?? 0) : 0
}

/**
 * Whether this team's server offers BERGA to the signed-in person. Old servers, signed-out
 * windows and failed checks all say no, so nothing of BERGA shows.
 */
export function useBergaEnabled(teamId: string | undefined): boolean {
  const user = useCurrentUser()
  const userId = user?.id ?? ''
  const check = useQuery(
    { ...bergaCapabilitiesQuery(teamId ?? '', userId), enabled: Boolean(teamId && userId) },
    queryClient,
  )

  return Boolean(teamId && userId) && !check.isError && check.data?.berga === true
}

/** The server lets BERGA use a Bot's Files, Bot tools and Private conversation. */
export function useBergaBotSections(teamId: string | undefined): boolean {
  const user = useCurrentUser()
  const userId = user?.id ?? ''
  const check = useQuery(
    { ...bergaCapabilitiesQuery(teamId ?? '', userId), enabled: Boolean(teamId && userId) },
    queryClient,
  )

  return Boolean(teamId && userId) && !check.isError && check.data?.botSections === true
}

/**
 * The person's Berga chat in this team, where the server lets Berga work as a Bot; undefined
 * elsewhere, while loading, or with no computer to run it yet.
 */
export function useBergaChatId(teamId: string | undefined): string | undefined {
  const userId = useCurrentUser()?.id ?? ''
  const asBot = useBergaBotSections(teamId)
  const chat = useQuery(
    {
      queryKey: [...bergaKeys.all(teamId ?? '', userId), 'chat'],
      queryFn: () => openBergaChat(teamId ?? '', locale),
      enabled: asBot,
      staleTime: Infinity,
      retry: false,
    },
    queryClient,
  )

  return asBot && !chat.isError ? chat.data : undefined
}

/** The server has the Director mode window (`director: 1`); an older one hides it. */
export function useBergaDirector(teamId: string | undefined): boolean {
  const user = useCurrentUser()
  const userId = user?.id ?? ''
  const check = useQuery(
    { ...bergaCapabilitiesQuery(teamId ?? '', userId), enabled: Boolean(teamId && userId) },
    queryClient,
  )

  return Boolean(teamId && userId) && !check.isError && check.data?.director === true
}

/** The Director's lessons can be listed and edited (`directorLessons: 1`). */
export function useBergaDirectorLessons(teamId: string | undefined): boolean {
  const user = useCurrentUser()
  const userId = user?.id ?? ''
  const check = useQuery(
    { ...bergaCapabilitiesQuery(teamId ?? '', userId), enabled: Boolean(teamId && userId) },
    queryClient,
  )

  return Boolean(teamId && userId) && !check.isError && check.data?.directorLessons === true
}

export function useBergaAutopilotEnabled(teamId: string | undefined): boolean {
  const user = useCurrentUser()
  const userId = user?.id ?? ''
  const check = useQuery(
    { ...bergaCapabilitiesQuery(teamId ?? '', userId), enabled: Boolean(teamId && userId) },
    queryClient,
  )

  return Boolean(teamId && userId) && !check.isError && check.data?.autopilot === true
}

export function useBergaAutopilotAssistedEnabled(teamId: string | undefined): boolean {
  const user = useCurrentUser()
  const userId = user?.id ?? ''
  const check = useQuery(
    { ...bergaCapabilitiesQuery(teamId ?? '', userId), enabled: Boolean(teamId && userId) },
    queryClient,
  )

  return Boolean(teamId && userId) && !check.isError && check.data?.autopilotAssisted === true
}

export function useBergaAutopilotScheduleEnabled(teamId: string | undefined): boolean {
  const user = useCurrentUser()
  const userId = user?.id ?? ''
  const check = useQuery(
    { ...bergaCapabilitiesQuery(teamId ?? '', userId), enabled: Boolean(teamId && userId) },
    queryClient,
  )

  return Boolean(teamId && userId) && !check.isError && check.data?.autopilotSchedule === true
}

export function useBergaAutopilotAutoEnabled(teamId: string | undefined): boolean {
  const user = useCurrentUser()
  const userId = user?.id ?? ''
  const check = useQuery(
    { ...bergaCapabilitiesQuery(teamId ?? '', userId), enabled: Boolean(teamId && userId) },
    queryClient,
  )

  return Boolean(teamId && userId) && !check.isError && check.data?.autopilotAuto === true
}

export function useBergaAutopilotRulesEnabled(teamId: string | undefined): boolean {
  const user = useCurrentUser()
  const userId = user?.id ?? ''
  const check = useQuery(
    { ...bergaCapabilitiesQuery(teamId ?? '', userId), enabled: Boolean(teamId && userId) },
    queryClient,
  )

  return Boolean(teamId && userId) && !check.isError && check.data?.autopilotRules === true
}
