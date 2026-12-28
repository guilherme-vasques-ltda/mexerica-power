// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback } from 'react'

import { api } from '../../api'
import { sidebarBackTarget } from '../../app/sidebarBackTarget'
import { refreshTeamResources } from '../../mexerica/connectors/team-resources'

import { attachSshSession } from './openSshTab'
import { selectActiveTab } from './store/workspaceState'

import type { WorkspaceBreadcrumbArgs, WorkspaceBreadcrumbResult } from './useWorkspaceBreadcrumb'

export type WorkspaceRefreshArgs = WorkspaceBreadcrumbArgs & WorkspaceBreadcrumbResult

export function useWorkspaceRefresh(a: WorkspaceRefreshArgs) {
  const {
    breadcrumb,
    workspaceStore,
    scope,
    grafanaInstance,
    sshTerminal,
    sidebarActive,
    sidebarRepositoryNav,
    closedSshTabsRef,
    updateTab,
    updateActiveTab,
    invalidateNamespaces,
  } = a
  const reloadActiveSsh = useCallback(() => {
    const tab = selectActiveTab(workspaceStore.getState())

    if (!tab?.sshTerminal) return
    const ssh = tab.sshTerminal
    const teamId = tab.scope.teamId

    if (ssh.sessionId) void api.sshTerminalClose(ssh.sessionId)
    closedSshTabsRef.current.delete(tab.id)
    updateTab(tab.id, (cur) =>
      cur.sshTerminal
        ? {
            ...cur,
            sshTerminal: {
              ...cur.sshTerminal,
              sessionId: null,
              status: 'connecting',
              error: null,
            },
          }
        : cur,
    )

    let promise: Promise<{ id: string }> | null = null

    if (tab.scope.kind === 'aws-account' && tab.active === 'aws.ec2') {
      promise = api.atlasStartAwsEc2Ssh(teamId, tab.scope.accountId, ssh.instanceName, ssh.region)
    } else if (tab.scope.kind === 'aws-account' && tab.active === 'aws.lightsail') {
      promise = api.atlasStartAwsLightsailSsh(
        teamId,
        tab.scope.accountId,
        ssh.instanceName,
        ssh.region,
      )
    } else if (tab.scope.kind === 'gcp-project' && tab.active === 'gcp.gce') {
      promise = api.atlasStartGcpComputeSsh(
        teamId,
        tab.scope.projectId,
        ssh.instanceName,
        ssh.region,
      )
    }
    if (!promise) return

    attachSshSession({ closedSshTabsRef, updateTab }, tab.id, promise)
  }, [closedSshTabsRef, updateTab, workspaceStore])

  const onRefresh = useCallback(() => {
    if (sshTerminal) {
      reloadActiveSsh()

      return
    }
    // Refresh is the one place that should re-fetch the namespace picker: the
    // list is otherwise cached per (tab, cluster) so ordinary navigation and
    // namespace picks don't pay for it.
    const tab = selectActiveTab(workspaceStore.getState())

    if (tab) {
      invalidateNamespaces(tab.id)
      void refreshTeamResources(tab.scope.teamId)
    }
    updateActiveTab((cur) => ({ ...cur, refreshKey: cur.refreshKey + 1 }))
  }, [updateActiveTab, sshTerminal, reloadActiveSsh, invalidateNamespaces, workspaceStore])

  const teamSegment = breadcrumb[0]
  const sidebarBack = scope
    ? sidebarBackTarget(scope, sidebarActive, grafanaInstance, sidebarRepositoryNav)
    : null

  return {
    onRefresh,
    teamSegment,
    sidebarBack,
  }
}
