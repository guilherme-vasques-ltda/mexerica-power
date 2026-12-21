import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query'

import { api } from '../../api.ts'

import { queryKeys } from './keys.ts'

import type { TeamMember } from '../../types/team.ts'

type ReadMembers = (teamId: string, includeRemoved?: boolean) => Promise<TeamMember[]>

export const archivedChatsQuery = (
  teamId: string,
  userId: string,
  search: string,
  refreshKey: number,
  includeStorage: boolean,
) =>
  infiniteQueryOptions({
    queryKey: [
      ...queryKeys.archivedChats(teamId, userId),
      search,
      refreshKey,
      includeStorage,
    ] as const,
    enabled: Boolean(teamId && userId),
    queryFn: ({ pageParam }) =>
      api.agentListConversations(teamId, {
        scope: 'mine',
        sort: 'archived',
        archivedStorage: includeStorage,
        limit: 30,
        search: search || undefined,
        cursor: pageParam,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => (page.hasMore ? (page.nextCursor ?? undefined) : undefined),
    gcTime: 0,
    refetchOnWindowFocus: false,
  })

export const architectureDiagramsQuery = (teamId: string) =>
  queryOptions({
    queryKey: queryKeys.architectureDiagrams(teamId),
    queryFn: () => api.archListDiagrams(teamId),
  })

/** A team's members, read once for every view showing them. */
export const teamMembersQuery = (
  teamId: string,
  read: ReadMembers = (id, removed) => api.atlasListTeamMembers(id, removed),
) =>
  queryOptions({
    queryKey: queryKeys.teamMembers(teamId),
    queryFn: () => read(teamId),
    staleTime: 60_000,
  })

/** The members and the people who left, for lines that name who did something long ago. */
export const teamRosterQuery = (
  teamId: string,
  read: ReadMembers = (id, removed) => api.atlasListTeamMembers(id, removed),
) =>
  queryOptions({
    queryKey: queryKeys.teamMembersWithRemoved(teamId),
    queryFn: () => read(teamId, true),
    staleTime: 60_000,
  })

/** The people in one chat, e.g. a channel's, which its `@` menu offers alone. */
export const participantsQuery = (teamId: string, sessionId: string) =>
  queryOptions({
    queryKey: queryKeys.participants(teamId, sessionId),
    queryFn: () => api.agentGetConversationParticipants(sessionId, teamId),
    staleTime: 60_000,
  })

/** The team's people with their public Bots, and the viewer's own: who a chat can bring in (#5683). */
export const teamDirectoryQuery = (teamId: string) =>
  queryOptions({
    queryKey: queryKeys.teamDirectory(teamId),
    queryFn: async () => (await api.agentGetTeamDirectory(teamId)).members,
    staleTime: 30_000,
  })

/** The chats teammates brought a Bot into without its owner: only the owner may read them. */
export const botGuestChatsQuery = (teamId: string, botId: string) =>
  queryOptions({
    queryKey: queryKeys.botGuestChats(teamId, botId),
    queryFn: async () => (await api.agentListBotGuestChats(botId, teamId)).chats,
    staleTime: 30_000,
  })

/** What a Bot saw of one such chat, read-only. */
export const botGuestChatQuery = (teamId: string, botId: string, chatId: string) =>
  queryOptions({
    queryKey: queryKeys.botGuestChat(teamId, botId, chatId),
    queryFn: async () => (await api.agentReadBotGuestChat(botId, chatId, teamId)).messages,
    staleTime: 30_000,
  })
