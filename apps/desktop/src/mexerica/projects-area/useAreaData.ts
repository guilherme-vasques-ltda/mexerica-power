// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQueries, useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { isBotRow } from '../../lib/agentAvatarChoices'
import { waitingInputRequests, waitingKey } from '../../lib/agentInputRequests'
import { useAgentRuntimeStates } from '../../lib/agentRuntimeStates'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { failureOf, runtimeBackgroundRunning, runtimeTurnActive } from '../../lib/runtimeExecution'
import { awaitsToolApproval } from '../../lib/subAgentState'
import { AGENT_PROVIDER } from '../../types/runtime'
import { readExternalOverview } from '../plugins/client'
import { usePlugins } from '../plugins/queries'
import { loadArea } from '../projects/client'
import { conversationProjectId } from '../projects/sidebar'

import { externalTask, nativeState, waitingFor } from './model'

import type { AreaTask } from './model'
import type { AgentConversation } from '../../api'
import type { RuntimeExecution } from '../../lib/runtimeExecution'
import type { Destination } from '../plugins/contract'
import type { ProjectArea } from '../projects/area-contract'

export const areaKeys = {
  area: (teamId: string, userId: string, projectId: string) =>
    [...queryKeys.team(teamId), 'mexerica-projects', userId, 'area', projectId] as const,
  external: (teamId: string, userId: string, connectionId: string) =>
    [...queryKeys.team(teamId), 'mexerica-projects', userId, 'external', connectionId] as const,
}

const EMPTY_AREA: ProjectArea = { groups: [], placements: [] }

/** A task opened here, with its one state worked out from what the app already knows. */
export function nativeTask(
  conversation: AgentConversation,
  live: RuntimeExecution | undefined,
  owner?: AgentConversation,
): AreaTask {
  const state = live ?? conversation.runtimeState
  const provider = conversation.agentRuntime
  const runtime = provider ? (AGENT_PROVIDER[provider]?.label ?? provider) : undefined
  const projectId = conversationProjectId(conversation)
  const asks = {
    question: waitingInputRequests(conversation).length > 0,
    'sign-in': Boolean(conversation.signInRequest),
    approval: awaitsToolApproval(live),
  }
  const kind = waitingFor(asks)

  return {
    ref: `task:${conversation.sessionId}`,
    title: conversation.title || conversation.firstMessage || '',
    state: nativeState({
      waiting: asks.question || asks['sign-in'] || asks.approval,
      working:
        runtimeTurnActive(state) ||
        runtimeBackgroundRunning(state) ||
        Boolean(conversation.activeRun),
      failed: Boolean(failureOf(state)),
      // A turn its person stopped comes back idle; only its phase says it did not finish.
      interrupted: state?.state === 'interrupted' || state?.phase === 'cancelled',
    }),
    who: owner?.title || runtime || 'Mexerica',
    ...(owner && {
      bot: {
        id: owner.sessionId,
        ...(owner.avatar && { avatar: owner.avatar }),
        ...(owner.avatarBackground && { avatarBackground: owner.avatarBackground }),
      },
    }),
    ...(runtime && { runtime }),
    ...(provider && { agentRuntime: provider }),
    ...(projectId && { projectId }),
    lastActivityAt: conversation.lastActiveAt ?? null,
    source: 'native',
    ...(conversation.isOwner && { own: true }),
    sessionId: conversation.sessionId,
    ...(kind && { waitingFor: kind }),
    ...(conversation.lifecycle && { lifecycle: conversation.lifecycle }),
    ...(conversation.canArchive !== undefined && { canArchive: conversation.canArchive }),
  }
}

/** The person's tasks of each project: Bots, chats and archived tasks stay out. */
export function useNativeTasks(teamId: string) {
  const list = useAgentSessions(teamId)
  const sessions = list.data
  const live = useAgentRuntimeStates()
  const waiting = waitingKey(sessions ?? [])

  const byProject = useMemo(() => {
    const byProject = new Map<string, AreaTask[]>()
    const bots = new Map(
      (sessions ?? []).filter((row) => isBotRow(row)).map((row) => [row.sessionId, row]),
    )

    for (const conversation of sessions ?? []) {
      const projectId = conversationProjectId(conversation)

      if (!projectId || conversation.archivedAt || conversation.kind === 'channel') continue
      if (isBotRow(conversation)) continue
      const tasks = byProject.get(projectId) ?? []

      // A Task under a Bot runs on its credentials; that Bot is who the person asked.
      const owner = bots.get(
        conversation.credentialSource?.sessionId ?? conversation.parentSessionId ?? '',
      )

      tasks.push(nativeTask(conversation, live.get(conversation.sessionId), owner))
      byProject.set(projectId, tasks)
    }

    return byProject
    // `waiting` is not read here, but a snooze that ends changes what a task says.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessions, live, waiting])

  return { byProject, settled: !list.isPending && !list.isFetching && !list.isPlaceholderData }
}

/** Capy connections the person tied to a Mexerica project; only they show here. */
export function linkedConnections(destinations: Destination[], projectId?: string) {
  return destinations.filter(
    (d) =>
      d.target.provider === 'capy' &&
      Boolean(d.mexericaProjectId) &&
      (!projectId || d.mexericaProjectId === projectId),
  )
}

/** The conversations of the linked Capy projects, read as the person while the page is open. */
export function useExternalTasks(teamId: string, projectId?: string) {
  const userId = useCurrentUser()?.id ?? ''
  const plugins = usePlugins(teamId)
  const linked = linkedConnections(plugins.data?.destinations ?? [], projectId)
  const reads = useQueries(
    {
      queries: linked.map((connection) => ({
        queryKey: areaKeys.external(teamId, userId, connection.id),
        queryFn: () => readExternalOverview(teamId, connection.id),
        enabled: Boolean(userId),
        staleTime: 60_000,
        refetchInterval: 60_000,
        refetchIntervalInBackground: false,
        retry: false,
      })),
    },
    queryClient,
  )
  const byProject = new Map<string, AreaTask[]>()

  linked.forEach((connection, index) => {
    const overview = reads[index]?.data

    if (!overview || !connection.mexericaProjectId) return
    const tasks = byProject.get(connection.mexericaProjectId) ?? []

    tasks.push(...overview.threads.map((thread) => externalTask(connection.id, thread)))
    byProject.set(connection.mexericaProjectId, tasks)
  })

  // A read that failed keeps what was shown before: the tasks stay, with when they were read.
  const behind = reads.flatMap((read) =>
    read.data && (read.data.stale || read.isError) ? [read.data.readAt ?? null] : [],
  )

  return {
    byProject,
    settled: !plugins.isPending && reads.every((read) => !read.isPending && !read.isFetching),
    failed: reads.some((read) => read.isError && !read.data),
    behindSince: behind.length
      ? (behind.filter((at): at is string => Boolean(at)).sort((a, b) => a.localeCompare(b))[0] ??
        null)
      : undefined,
  }
}

export function useProjectArea(teamId: string, projectId: string | undefined) {
  const userId = useCurrentUser()?.id ?? ''
  const query = useQuery(
    {
      queryKey: areaKeys.area(teamId, userId, projectId ?? ''),
      queryFn: () => loadArea(teamId, projectId!),
      enabled: Boolean(userId && projectId),
      staleTime: 30_000,
    },
    queryClient,
  )

  return {
    area: query.data ?? EMPTY_AREA,
    ready: query.isSuccess,
    error: query.isError,
    refetch: query.refetch,
  }
}
