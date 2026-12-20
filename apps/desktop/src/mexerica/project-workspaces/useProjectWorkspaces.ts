// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useEffect, useSyncExternalStore } from 'react'

import {
  getWorktrees,
  refreshWorktrees,
  subscribeToWorktrees,
  workspaceRequest,
} from './projectWorkspaceClient.ts'

import type { WorktreeRecord } from './contract.ts'

const empty: WorktreeRecord[] = []

export function useProjectWorkspaces(teamId: string | undefined) {
  const snapshot = useCallback(() => getWorktrees(teamId) ?? empty, [teamId])

  useEffect(() => {
    if (!teamId || !window.api?.projectWorkspace) return
    const refresh = () => {
      void refreshWorktrees(teamId).catch(() => {})
    }

    refresh()
    window.addEventListener('focus', refresh)

    return () => window.removeEventListener('focus', refresh)
  }, [teamId])

  return useSyncExternalStore(subscribeToWorktrees, snapshot, () => empty)
}

export function useWorkspacePolling(
  task: () => Promise<unknown>,
  interval: number,
  enabled = true,
  commandTeam?: string,
) {
  useEffect(() => {
    if (!enabled) return
    let pending = false
    const refresh = () => {
      if (pending || document.hidden) return
      pending = true
      void task()
        .catch(() => {})
        .finally(() => {
          pending = false
        })
    }

    refresh()
    const timer = window.setInterval(refresh, interval)

    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    let unsubscribe: (() => void) | undefined

    if (commandTeam && typeof window.api?.onProjectCommandsChanged === 'function') {
      unsubscribe = window.api.onProjectCommandsChanged((team) => {
        if (team === commandTeam) refresh()
      })
      void workspaceRequest('project-commands:subscribe', commandTeam, {}).catch(() => {})
    }

    return () => {
      unsubscribe?.()
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [task, interval, enabled, commandTeam])
}
