// Everything the linked screen reads, put together.
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'

import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { isBotRow } from '../../lib/agentAvatarChoices'
import { useAgentRuntimeStates } from '../../lib/agentRuntimeStates'
import { queryClient } from '../../lib/query/client'
import { runtimeBackgroundRunning, runtimeTurnActive } from '../../lib/runtimeExecution'

import { listFilter, withoutNested } from './model'
import { issuesQuery, metaQuery, tasksQuery } from './queries'

import type { Choices } from './model'
import type { Where } from './queries'
import type { Issue, IssueTask } from '../../../shared/mexerica/project-issues/model'

const SEARCH_WAIT_MS = 300

function useSettled(value: string) {
  const [settled, setSettled] = useState(value)

  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), SEARCH_WAIT_MS)

    return () => clearTimeout(timer)
  }, [value])

  return settled
}

const watchOnline = (changed: () => void) => {
  window.addEventListener('online', changed)
  window.addEventListener('offline', changed)

  return () => {
    window.removeEventListener('online', changed)
    window.removeEventListener('offline', changed)
  }
}

export const useOnline = () => useSyncExternalStore(watchOnline, () => navigator.onLine)

export function useIssueData(at: Where, choices: Choices) {
  const meta = useQuery(metaQuery(at), queryClient)
  const q = useSettled(choices.q)
  const filter = listFilter({ ...choices, q }, meta.data?.viewer.id)
  const list = useInfiniteQuery(
    // "Mine" waits to know who is looking.
    { ...issuesQuery(at, filter), enabled: choices.tab !== 'mine' || Boolean(meta.data) },
    queryClient,
  )
  const tasks = useQuery(tasksQuery(at), queryClient)
  const sessions = useAgentSessions(at.teamId).data
  const live = useAgentRuntimeStates()
  const loaded = useMemo(() => {
    const byId = new Map<string, Issue>()

    for (const page of list.data?.pages ?? [])
      for (const issue of page.issues) byId.set(issue.id, issue)

    return [...byId.values()]
  }, [list.data])
  const byIssue = useMemo(() => {
    const byIssue = new Map<string, IssueTask[]>()

    for (const task of tasks.data?.tasks ?? [])
      if (task.issueId) byIssue.set(task.issueId, [...(byIssue.get(task.issueId) ?? []), task])

    return byIssue
  }, [tasks.data])
  const bots = useMemo(
    () =>
      new Map(
        (sessions ?? [])
          .filter((row) => isBotRow(row))
          .map((row) => [
            row.sessionId,
            { avatar: row.avatar, avatarBackground: row.avatarBackground },
          ]),
      ),
    [sessions],
  )
  const running = new Set(
    (tasks.data?.tasks ?? [])
      .map((task) => task.sessionId)
      .filter((id) => {
        const state = live.get(id)

        return runtimeTurnActive(state) || runtimeBackgroundRunning(state)
      }),
  )

  return {
    meta,
    list,
    issues: loaded,
    top: useMemo(() => withoutNested(loaded), [loaded]),
    tasks: tasks.data?.tasks ?? [],
    byIssue,
    bots,
    running,
    filtered: Object.keys(filter).length > 0,
  }
}
