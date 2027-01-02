// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useEffect, useState } from 'react'

import { api, isNetworkError, isSessionRejected, onForbidden } from '../../api'
import { readAccountStorage, writeAccountStorage } from '../../app/accountStorage'
import { restoreNavigation } from '../../app/workspaceTabFactory'
import { LAST_TEAM_STORAGE_KEY } from '../../app/workspaceTabState'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { stepNavigation } from '../../lib/navHistory'
import { listFollowsHistory } from '../../mexerica/list-follows-history/listFollowsHistory'
import { keepTeams, keptTeamIds, keptTeams } from '../../mexerica/opening/kept'
import { takeBackStep } from '../../mexerica/connectors/back-step'

import { selectHistoryStep, selectScope } from './store/workspaceState'

import type { WorkspaceActiveTabResult } from './useWorkspaceActiveTab'
import type { WorkspaceShellStateResult } from './useWorkspaceShellState'
import type { WorkspaceTabSyncResult } from './useWorkspaceTabSync'
import type { WorkspaceProps } from './workspaceProps'
import type { AtlasTeam } from '../../types'

const FORBIDDEN_RELIST_MS = 30_000

type Args = WorkspaceProps &
  WorkspaceShellStateResult &
  WorkspaceActiveTabResult &
  WorkspaceTabSyncResult

// The window's first listing, asked for while the workspace is still rendering.
let early: { userId: string; teams: Promise<AtlasTeam[]> | null } | null = null

function startTeams(userId: string) {
  if (early?.userId === userId) return
  const teams = api.atlasListTeams()

  // `loadTeams` handles a failure; until it waits for this one, nothing does.
  teams.catch(() => null)
  early = { userId, teams }
}

function dropTeams() {
  if (early) early.teams = null
}

function listTeams(userId: string): Promise<AtlasTeam[]> {
  const teams = early?.userId === userId ? early.teams : null

  dropTeams()

  return teams ?? api.atlasListTeams()
}

/** Asks for the teams on the workspace's first render, so the panes' first `loadTeams`
 * finds the request on its way, and hands the props on. Only for what the consent gate let in. */
export function useEarlyTeams(props: WorkspaceProps): WorkspaceProps {
  useState(() => {
    startTeams(props.user.id)
  })
  // The panes' effects run first. A listing left by a pane that failed to render would go stale.
  useEffect(dropTeams, [])

  return props
}

export function useWorkspaceTeams(a: Args) {
  const {
    user,
    setTeams,
    workspaceStore,
    workspaceActions,
    setError,
    setTeamsLoading,
    setBackendUnreachable,
    backendRetryTimerRef,
    loadTeamsTokenRef,
    setTeamsLoaded,
    updateActiveTab,
  } = a

  const navigateHistory = useCallback(
    (direction: -1 | 1) => {
      const target = selectHistoryStep(workspaceStore.getState(), direction)

      if (target !== 'tab' && direction === -1 && takeBackStep(workspaceStore)) return
      if (target === 'surface') {
        workspaceActions.stepSurface(direction)
        listFollowsHistory(workspaceStore.getState())
      }
      if (target !== 'tab') return
      updateActiveTab(
        (tab) => {
          const step = stepNavigation(tab, direction)

          if (!step) return tab

          return restoreNavigation(tab, step.snapshot, step.index)
        },
        { history: 'restore' },
      )
    },
    [updateActiveTab, workspaceActions, workspaceStore],
  )

  // Restored tabs whose team this account no longer belongs to are dropped
  // from every session; the workspace's team falls back to the last one used.
  const bootstrapTeams = useCallback(
    (nextTeams: AtlasTeam[]) => {
      keepTeams(nextTeams)
      setTeams(nextTeams)
      setTeamsLoaded(true)
      const storedTeamId = readAccountStorage(LAST_TEAM_STORAGE_KEY)
      const preferred = nextTeams.find((team) => team.id === storedTeamId) ?? nextTeams.at(0)

      workspaceActions.retainTeams(
        nextTeams.map((team) => team.id),
        preferred?.id ?? null,
      )
      const teamId = selectScope(workspaceStore.getState())?.teamId

      // With zero teams, leave `error`/`onboardingActive` alone: a pending
      // invitation may still arrive, and the auto-entry effect makes that call
      // once both lists have resolved.
      if (!teamId) return
      writeAccountStorage(LAST_TEAM_STORAGE_KEY, teamId)
      setError(null)
    },
    [setTeams, setTeamsLoaded, setError, workspaceActions, workspaceStore],
  )

  const loadTeams = useCallback(async () => {
    // The retry below re-enters through this local function: `loadTeams` is
    // not yet initialized inside its own `useCallback`.
    const run = async (): Promise<void> => {
      const token = ++loadTeamsTokenRef.current

      if (backendRetryTimerRef.current != null) {
        window.clearTimeout(backendRetryTimerRef.current)
        backendRetryTimerRef.current = null
      }
      setError(null)
      setTeamsLoading(true)
      try {
        const ts = await listTeams(user.id)

        if (token !== loadTeamsTokenRef.current) return // superseded / unmounted
        setBackendUnreachable(false)
        bootstrapTeams(ts)
      } catch (e) {
        if (token !== loadTeamsTokenRef.current) return // don't touch state or schedule a retry
        // A transient connectivity failure on first load isn't a dead end — the
        // backend may be momentarily unreachable (a network blip, or in local dev
        // still booting). Poll until it's back instead of stranding the user on a
        // manual Retry button; genuine app errors still surface immediately.
        // A rejected session signs the app out through api.onSessionRejected.
        if (isSessionRejected(e)) return
        if (isNetworkError(e)) {
          setBackendUnreachable(true)
          backendRetryTimerRef.current = window.setTimeout(() => void run(), 1500)
        } else {
          setBackendUnreachable(false)
          // Error detail goes through the global toast (never inline); the gate
          // keeps only a generic Retry affordance via `error`.
          toast.apiError(t('Could not load teams'), e)
          setError(t('Could not load teams.'))
        }
      } finally {
        if (token === loadTeamsTokenRef.current) setTeamsLoading(false)
      }
    }

    await run()
  }, [
    user.id,
    bootstrapTeams,
    backendRetryTimerRef,
    loadTeamsTokenRef,
    setBackendUnreachable,
    setError,
    setTeamsLoading,
  ])

  useEffect(() => {
    const tokens = loadTeamsTokenRef
    const retryTimer = backendRetryTimerRef

    const kept = keptTeams()

    if (!workspaceStore.getState().teamsKnown) {
      workspaceActions.showKeptTeams(keptTeamIds())
      if (workspaceStore.getState().teamsKnown) {
        setTeams(kept)
        setTeamsLoaded(true)
      }
    }
    void loadTeams()

    return () => {
      // Invalidate any in-flight load so its late resolve/reject is ignored.
      tokens.current++
      if (retryTimer.current != null) window.clearTimeout(retryTimer.current)
    }
  }, [
    loadTeams,
    loadTeamsTokenRef,
    backendRetryTimerRef,
    setTeams,
    setTeamsLoaded,
    workspaceActions,
    workspaceStore,
  ])

  // Removal by another admin reaches this account only as `forbidden` on the
  // team's polls. Listing the teams again drops the lost team's tabs, and their
  // polls with them. A refusal for want of a role lists the same teams, so one
  // listing per interval is enough.
  useEffect(() => {
    let listedAt = -Infinity

    onForbidden(() => {
      const now = performance.now()

      if (now - listedAt < FORBIDDEN_RELIST_MS) return
      listedAt = now
      void loadTeams()
    })

    return () => onForbidden(null)
  }, [loadTeams])

  return {
    navigateHistory,
    bootstrapTeams,
    loadTeams,
  }
}

export type WorkspaceTeamsResult = ReturnType<typeof useWorkspaceTeams>
