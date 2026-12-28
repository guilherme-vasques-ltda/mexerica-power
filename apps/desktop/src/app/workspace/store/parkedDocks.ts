import { LINEAR_PAGE_KEY } from '../../../lib/linearNav.ts'
import { isFreshTeamTab } from '../../workspaceTabFactory.ts'
import { NO_SESSION_TAB_BUCKET_KEY } from '../../workspaceTabState.ts'

import { MAIN_PAGE_DOCK_KEY, selectBucket } from './workspaceState.ts'
import { adoptBucketsIn } from './workspaceTabOps.ts'

import type { WorkspaceTabState } from '../../workspaceTabState'
import type { TabBucket, WorkspaceState } from './workspaceState'

/**
 * The only pages that wait for their team. Anything else ends at the switch, so a page added
 * later does too until it is listed here: a page that holds a remote session (SSH, a pod or
 * node shell, a runtime terminal, a Desktop) must never be.
 */
const WAITING_PAGES = new Set([
  'team.new-tab',
  'team.terminal',
  'team.browser',
  'team.files',
  'team.artifact',
  'team.architecture',
  'team.designs',
  'team.monitoring',
  'team.dashboards',
  'team.repository',
  LINEAR_PAGE_KEY,
  'team.observability',
  'observability.dashboards',
  'observability.datasources',
  'observability.alerts',
])

export function canWaitForTeam(tab: WorkspaceTabState): boolean {
  return (
    tab.scope.kind === 'team' &&
    WAITING_PAGES.has(tab.active) &&
    // A terminal's filter names the conversation runtime it runs on; without one it is local.
    (tab.active !== 'team.terminal' || tab.filter === '') &&
    tab.sshTerminal === null &&
    tab.kubeconfigContext === null &&
    // Still connecting to a cluster.
    !tab.switching
  )
}

/** Where Home's or the main page's dock keeps a team's tabs while another team is on screen. */
export const parkedDockKey = (sessionKey: string, teamId: string) => `${sessionKey}:${teamId}`

function keepTabs(bucket: TabBucket, keep: (tab: WorkspaceTabState) => boolean): TabBucket {
  const tabs = bucket.tabs.filter(keep)

  if (tabs.length === bucket.tabs.length) return bucket
  // With its front tab gone a dock falls back to one already opened, if any, so that a page
  // nobody has looked at yet does not load.
  const activeTabId = tabs.some((tab) => tab.id === bucket.activeTabId)
    ? bucket.activeTabId
    : (tabs.findLast((tab) => bucket.mountedTabIds.has(tab.id))?.id ?? null)

  return { ...bucket, tabs, activeTabId }
}

/**
 * Applied to every write of a waiting dock: it stays closed even if its terminal opens a link, and
 * a tab that lands on a page that cannot wait ends.
 */
export function settleParkedDock(key: string, bucket: TabBucket): TabBucket {
  const parked = [NO_SESSION_TAB_BUCKET_KEY, MAIN_PAGE_DOCK_KEY].some((dock) =>
    key.startsWith(`${dock}:`),
  )

  if (!parked) return bucket
  const kept = keepTabs(bucket, canWaitForTeam)

  return kept.dockOpen ? { ...kept, dockOpen: false } : kept
}

/**
 * A dock that belongs to no chat (Home's, the main page's) shows one team at a time. The tabs of
 * the team being left that can wait, and the local terminals behind them, move to a bucket of
 * their own until that team is back, as a chat's dock waits for its chat; the others end here.
 * It is one step, so the teardown observer never sees a waiting terminal gone. Home's dock also
 * ends what cannot wait when its own team is chosen again, as it always has.
 */
export function swapTeamTabs(
  state: WorkspaceState,
  sessionKey: string,
  teamId: string,
): WorkspaceState {
  const shown = selectBucket(state, sessionKey)
  const ownKey = parkedDockKey(sessionKey, teamId)
  const returning = state.buckets[ownKey] as TabBucket | undefined
  const staying = keepTabs(
    shown,
    (tab) =>
      tab.scope.teamId === teamId && (sessionKey === MAIN_PAGE_DOCK_KEY || canWaitForTeam(tab)),
  )

  if (!returning && staying === shown) return state
  const leaving: Record<string, TabBucket> = {}

  for (const { scope } of shown.tabs) {
    if (scope.teamId === teamId) continue
    leaving[parkedDockKey(sessionKey, scope.teamId)] = keepTabs(
      shown,
      (tab) => tab.scope.teamId === scope.teamId && canWaitForTeam(tab) && !isFreshTeamTab(tab),
    )
  }
  const buckets = { ...adoptBucketsIn(state.buckets, leaving), [sessionKey]: staying }

  if (!returning) return { ...state, buckets }
  const { [ownKey]: _shownAgain, ...rest } = buckets
  // Tabs of this team already on show join the ones that waited.
  const { [ownKey]: merged } = adoptBucketsIn({ [ownKey]: returning }, { [ownKey]: staying })

  return {
    ...state,
    buckets: { ...rest, [sessionKey]: { ...merged, dockOpen: shown.dockOpen } },
  }
}
