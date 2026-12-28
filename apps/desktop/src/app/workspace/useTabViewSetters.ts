// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useMemo } from 'react'

import { refreshTeamResources } from '../../mexerica/connectors/team-resources'

import type { WorkspaceTabState } from '../workspaceTabState'
import type { UpdateWorkspaceTab } from './paneTypes'

export function useTabViewSetters(tabId: string, updateTab: UpdateWorkspaceTab, teamId?: string) {
  const fields = useMemo(() => {
    const field =
      <K extends keyof WorkspaceTabState>(key: K) =>
      (value: WorkspaceTabState[K]) => {
        updateTab(tabId, (cur) => (cur[key] === value ? cur : { ...cur, [key]: value }))
      }

    return {
      setGrafanaInstance: field('grafanaInstance'),
      setDashboardTarget: field('dashboardTarget'),
      setTraceDatasourceTarget: field('traceDatasourceTarget'),
      setLogDatasourceTarget: field('logDatasourceTarget'),
      setGithubNav: field('githubNav'),
      setRepoProvider: field('repoProvider'),
      setGitlabNav: field('gitlabNav'),
      onCount: field('count'),
      onLoading: field('viewLoading'),
    }
  }, [tabId, updateTab])
  const onSelectActive = useCallback(
    // `filter` lets callers deep-link to a list pre-narrowed to a query (e.g.
    // the Cluster Overview jumping to Pods + `status=Running`). Defaults to
    // clearing the filter, matching plain nav-item clicks.
    (key: string, filter = '') => {
      updateTab(tabId, (cur) => ({
        ...cur,
        active: key,
        target: null,
        // Section-root nav: Dashboards always lands on its list page.
        nuphosDashboard: null,
        dashboardTarget: key === 'observability.dashboards' ? cur.dashboardTarget : null,
        traceDatasourceTarget: null,
        logDatasourceTarget: null,
        grafanaInstance:
          key === 'observability.dashboards' ||
          key === 'observability.alerts' ||
          key === 'observability.datasources'
            ? cur.grafanaInstance
            : null,
        filter,
        count: 0,
      }))
    },
    [tabId, updateTab],
  )
  const onAccountsChanged = useCallback(() => {
    // The tab's refresh key only reloads its page. Other panes may show the
    // same binding, so invalidate the team inventory on an actual change.
    if (teamId) void refreshTeamResources(teamId)
    updateTab(tabId, (cur) => ({ ...cur, refreshKey: cur.refreshKey + 1 }))
  }, [tabId, updateTab, teamId])

  return {
    ...fields,
    onSelectActive,
    onAccountsChanged,
  }
}
