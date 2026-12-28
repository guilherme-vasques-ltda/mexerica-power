import { useMemo } from 'react'

import type { AwsAccount, GcpProject, Scope } from '../../types'
import type { WorkspaceTabState } from '../workspaceTabState'

export function useTabConnectorActions({
  tabId,
  tab,
  enterScopeInTab,
}: {
  tabId: string
  tab: Pick<WorkspaceTabState, 'scope'>
  enterScopeInTab: (tabId: string, next: Scope, defaultActive?: string) => void
}) {
  const teamId = tab.scope.teamId

  return useMemo(() => {
    const open = (scope: Scope, defaultActive?: string) =>
      enterScopeInTab(tabId, scope, defaultActive)

    return {
      onPickAwsRole: (role: AwsAccount) =>
        open(
          {
            kind: 'aws-account',
            teamId,
            accountId: role.accountId,
            roleId: role.roleId,
            roleArn: role.roleArn,
          },
          'aws.role',
        ),
      onPickGcpServiceAccount: (serviceAccount: GcpProject) =>
        open(
          {
            kind: 'gcp-project',
            teamId,
            projectId: serviceAccount.projectId,
            serviceAccountId: serviceAccount.serviceAccountId,
          },
          'gcp.service-account',
        ),
      onOpenAwsAccountRoles: (accountId: string) =>
        open({ kind: 'aws-account', teamId, accountId }, 'aws.roles'),
      onOpenAwsAccountResources: (accountId: string) =>
        open({ kind: 'aws-account', teamId, accountId }),
      // A connector scope whose binding vanished (deleted, or an engine we no longer
      // release) exits the same way every other connector scope does — back to the
      // team root, matching sidebarBackTarget.
      onExitToConnectors: () => open({ kind: 'team', teamId }, 'team.agent'),
      // Arriving from the Connectors table lands on the connection's access policy,
      // mirroring AWS/GCP/Cloudflare, whose rows open their permission page rather
      // than their operational content. The sidebar entry still opens Overview.
      onOpenDatabaseConnection: (connectionId: string) =>
        open({ kind: 'database-connection', teamId, connectionId }, 'database.access'),
      onOpenDatabaseConnectionOverview: (connectionId: string) =>
        open({ kind: 'database-connection', teamId, connectionId }),
      onOpenAzureSubscriptionApps: (subscriptionId: string) =>
        open({ kind: 'azure-subscription', teamId, subscriptionId }, 'azure.apps'),
      onOpenGcpProjectServiceAccounts: (projectId: string) =>
        open({ kind: 'gcp-project', teamId, projectId }, 'gcp.service-accounts'),
      onOpenGcpProjectResources: (projectId: string) =>
        open({ kind: 'gcp-project', teamId, projectId }),
      onOpenCloudflareAccountIam: (accountId: string) =>
        open({ kind: 'cloudflare-account', teamId, accountId }, 'cloudflare.iam'),
      onOpenCloudflareAccountResources: (accountId: string) =>
        open({ kind: 'cloudflare-account', teamId, accountId }),
      onOpenLinodeAccount: (accountId: string) =>
        open({ kind: 'linode-account', teamId, accountId }),
      onOpenHetznerAccount: (accountId: string) =>
        open({ kind: 'hetzner-account', teamId, accountId }),
      onOpenTencentAccount: (accountId: string) =>
        open({ kind: 'tencent-account', teamId, accountId }),
      onOpenAliyunAccount: (accountId: string) =>
        open({ kind: 'aliyun-account', teamId, accountId }),
      onOpenVolcengineAccount: (accountId: string) =>
        open({ kind: 'volcengine-account', teamId, accountId }),
      onOpenBetterStackIntegration: (integrationId: string) =>
        open({ kind: 'betterstack-integration', teamId, integrationId }),
      onOpenUptimeKumaInstance: (instanceId: string) =>
        open({ kind: 'uptime-kuma-instance', teamId, instanceId }),
      onOpenTailscaleClient: (clientId: string) =>
        open({ kind: 'tailscale-client', teamId, clientId }),
      onOpenZeaburProvider: (zeaburId: string) =>
        open({ kind: 'zeabur-provider', teamId, zeaburId }),
    }
  }, [enterScopeInTab, teamId, tabId])
}
