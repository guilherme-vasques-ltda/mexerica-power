// The Agents of a project and what each cited one is doing (MEP-2961), asked of the server.
import { useQuery } from '@tanstack/react-query'

import { parseCitedAnswers, parseProjectAgents } from '../../../shared/mexerica/project-agents'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { locale } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { request } from '../projects/client'
import { projectKeys, useCapability } from '../projects/queries'

import type { CiteMessage } from '../../../shared/mexerica/project-agents'

const POLL_MS = 2500

const key = (teamId: string, userId: string, projectId: string) =>
  [...projectKeys.all(teamId, userId), 'agents', projectId] as const

const answersKey = (teamId: string, userId: string, projectId: string) =>
  [...projectKeys.all(teamId, userId), 'cited', projectId] as const

/** The Agents in the project and those that could join; nothing from a server without them. */
export function useProjectAgents(teamId: string, projectId: string, on = true) {
  const userId = useCurrentUser()?.id ?? ''
  const able = useCapability(teamId, 'agents')
  const enabled = Boolean(on && able && userId)
  const list = useQuery(
    {
      queryKey: key(teamId, userId, projectId),
      queryFn: async () => {
        const value = (await request(teamId, { kind: 'projectAgents', projectId })) as {
          agents?: unknown
          addable?: unknown
        }

        return {
          agents: parseProjectAgents(value.agents),
          addable: parseProjectAgents(value.addable),
        }
      },
      enabled,
    },
    queryClient,
  )

  return { enabled, agents: list.data?.agents ?? [], addable: list.data?.addable ?? [] }
}

export function useAgentChanges(teamId: string, projectId: string) {
  const userId = useCurrentUser()?.id ?? ''
  const change = async (kind: 'addProjectAgent' | 'removeProjectAgent', agentId: string) => {
    await request(teamId, { kind, projectId, agentId })
    await queryClient.invalidateQueries({ queryKey: key(teamId, userId, projectId) })
  }

  return {
    add: (agentId: string) => change('addProjectAgent', agentId),
    remove: (agentId: string) => change('removeProjectAgent', agentId),
  }
}

export function useCitedAnswers(teamId: string, projectId: string, on: boolean) {
  const userId = useCurrentUser()?.id ?? ''
  const answers = useQuery(
    {
      queryKey: answersKey(teamId, userId, projectId),
      queryFn: async () =>
        parseCitedAnswers(await request(teamId, { kind: 'citedAnswers', projectId })),
      enabled: Boolean(on && userId),
      refetchInterval: (query) =>
        query.state.data?.some((item) => item.state !== 'failed') ? POLL_MS : false,
    },
    queryClient,
  )
  const cite = async (message: CiteMessage) => {
    await request(teamId, { kind: 'citeAgents', projectId, locale, ...message })
    await queryClient.invalidateQueries({ queryKey: answersKey(teamId, userId, projectId) })
  }

  return { items: answers.data ?? [], cite }
}
