import { CloudLogo } from '../../components/CloudLogo'
import { DatabaseEngineGlyph } from '../../components/DatabaseEngineIcon'
import { isDatabaseEngineReleased } from '../../lib/databaseRelease'

import type {
  DatabaseConnection,
  GithubInstallation,
  GitlabBindingNamespaces,
  GrafanaInstance,
} from '../../types'
import type { AccountSet } from '../workspaceTabState'
import type { ComponentProps } from 'react'

function integrationItem(
  provider: ComponentProps<typeof CloudLogo>['provider'],
  id: string,
  label: string,
) {
  return {
    key: `integration:${provider}:${id}`,
    label,
    iconNode: <CloudLogo provider={provider} size={16} />,
    enabled: true,
  }
}

export function computeRootIntegrations({
  teamId,
  accounts,
  databaseConnectionsByTeam,
  grafanaInstancesByTeam,
  githubInstallationsByTeam,
  gitlabNamespacesByTeam,
}: {
  teamId: string | undefined
  accounts: AccountSet | undefined
  databaseConnectionsByTeam: Record<string, DatabaseConnection[] | undefined>
  grafanaInstancesByTeam: Record<string, GrafanaInstance[] | undefined>
  githubInstallationsByTeam: Record<string, GithubInstallation[] | undefined>
  gitlabNamespacesByTeam: Record<string, GitlabBindingNamespaces[] | undefined>
}) {
  const databaseItems = [
    // Bound databases are connectors: one item per connection, keyed by
    // engine so PostgreSQL later joins the same sidebar section.
    ...(teamId
      ? (databaseConnectionsByTeam[teamId] ?? [])
          .filter((connection) => isDatabaseEngineReleased(connection.engine))
          .map((connection) => ({
            key: `integration:${connection.engine}:${connection.id}`,
            label: connection.name,
            iconNode: <DatabaseEngineGlyph engine={connection.engine} className="h-3.5 w-3.5" />,
            enabled: true,
          }))
      : []),
  ]

  if (!accounts) return databaseItems
  const awsAccounts = Array.from(
    new Map(accounts.aws.map((account) => [account.accountId, account])).values(),
  )
  const gcpProjects = Array.from(
    new Map(accounts.gcp.map((project) => [project.projectId, project])).values(),
  )

  return [
    ...databaseItems,
    ...awsAccounts.map((account) =>
      integrationItem('aws', account.accountId, account.alias || account.accountId),
    ),
    ...gcpProjects.map((project) =>
      integrationItem('gcp', project.projectId, project.alias || project.projectId),
    ),
    // Navigation shortcut only: the Observability sidebar group lists each
    // GCP project's Cloud Monitoring metrics page (the canonical home stays
    // inside the project scope, next to GKE/GCE).
    ...gcpProjects.map((project) => {
      return {
        key: `integration:gcp-monitoring:${project.projectId}`,
        label: `${project.alias || project.projectId} · Cloud Monitoring`,
        iconNode: <CloudLogo provider="gcp" size={16} />,
        enabled: true,
      }
    }),
    ...accounts.cloudflare.map((account) =>
      integrationItem('cloudflare', account.accountId, account.accountName || account.accountId),
    ),
    ...accounts.linode.map((account) => integrationItem('linode', account.id, account.label)),
    ...accounts.hetzner.map((account) => integrationItem('hetzner', account.id, account.label)),
    ...accounts.betterstack.map((integration) =>
      integrationItem('betterstack', integration.id, integration.label),
    ),
    ...accounts.uptimeKuma.map((instance) =>
      integrationItem('uptime-kuma', instance.id, instance.label),
    ),
    ...accounts.secureframe.map((integration) =>
      integrationItem('secureframe', integration.id, integration.label),
    ),
    ...accounts.vanta.map((integration) =>
      integrationItem('vanta', integration.id, integration.label),
    ),
    ...accounts.tailscale.map((client) => integrationItem('tailscale', client.id, client.label)),
    ...accounts.zeabur.map((provider) =>
      integrationItem('zeabur', provider.zeaburId, provider.name),
    ),
    ...accounts.tencent.map((account) => integrationItem('tencent', account.id, account.label)),
    ...accounts.aliyun.map((account) => integrationItem('aliyun', account.id, account.label)),
    ...accounts.volcengine.map((account) =>
      integrationItem('volcengine', account.id, account.label),
    ),
    // Keyed by subscriptionId (not binding id) — the azure-subscription
    // scope anchors on it, so the sidebar key doubles as the nav target.
    // Deduped on it too: two App bindings on the same subscription are one
    // navigable place (the apps drill-down lists both), not two rows.
    ...accounts.azure
      .filter(
        (account, index, list) =>
          list.findIndex((other) => other.subscriptionId === account.subscriptionId) === index,
      )
      .map((account) => integrationItem('azure', account.subscriptionId, account.label)),
    ...(teamId
      ? (grafanaInstancesByTeam[teamId] ?? []).map((instance) =>
          integrationItem('grafana', instance.id, instance.name),
        )
      : []),
    ...(teamId
      ? (githubInstallationsByTeam[teamId] ?? []).map((installation) =>
          integrationItem('github', String(installation.installationId), installation.accountLogin),
        )
      : []),
    ...(teamId
      ? (gitlabNamespacesByTeam[teamId] ?? []).flatMap((entry) =>
          entry.namespaces.length > 0
            ? entry.namespaces.map((ns) => ({
                key: `integration:gitlab:${entry.bindingId}:${ns.fullPath}`,
                label: ns.kind === 'user' ? `@${ns.fullPath}` : ns.name,
                iconNode: <CloudLogo provider="gitlab" size={16} />,
                enabled: true,
              }))
            : [
                // Namespace listing failed (e.g. revoked token) — fall back
                // to a binding-level item that lands on the accounts list.
                {
                  key: `integration:gitlab:${entry.bindingId}`,
                  label: entry.username,
                  iconNode: <CloudLogo provider="gitlab" size={16} />,
                  enabled: true,
                },
              ],
        )
      : []),
  ]
}
