import { DEFAULT_GITHUB_NAV } from '../../lib/appRoutes'
import { connectorParentScope } from '../../lib/connectorScopeCrumb'
import { DEFAULT_GITLAB_NAV } from '../../views/gitlabNav'

import type { ConnectorParentKind } from '../../lib/connectorScopeCrumb'
import type { Scope } from '../../types'
import type { GitlabNavState } from '../../views/gitlabNav'
import type { WorkspaceTabState } from '../workspaceTabState'
import type { SidebarTeamMaps } from './sidebarKeyTabUpdate'

/** The connector each provider's sidebar row opens, and its landing page. */
const CONNECTOR_PLACES: Record<string, { kind: ConnectorParentKind; active: string }> = {
  aws: { kind: 'aws-account', active: 'aws.clusters' },
  gcp: { kind: 'gcp-project', active: 'gcp.clusters' },
  'gcp-monitoring': { kind: 'gcp-project', active: 'gcp.metrics' },
  cloudflare: { kind: 'cloudflare-account', active: 'cloudflare.zones' },
  linode: { kind: 'linode-account', active: 'linode.instances' },
  hetzner: { kind: 'hetzner-account', active: 'hetzner.servers' },
  betterstack: { kind: 'betterstack-integration', active: 'betterstack.monitors' },
  'uptime-kuma': { kind: 'uptime-kuma-instance', active: 'uptime-kuma.monitors' },
  mongodb: { kind: 'database-connection', active: 'database.overview' },
  tailscale: { kind: 'tailscale-client', active: 'tailscale.devices' },
  tencent: { kind: 'tencent-account', active: 'tencent.clusters' },
  aliyun: { kind: 'aliyun-account', active: 'aliyun.clusters' },
  volcengine: { kind: 'volcengine-account', active: 'volcengine.clusters' },
  azure: { kind: 'azure-subscription', active: 'azure.apps' },
  zeabur: { kind: 'zeabur-provider', active: 'zeabur.projects' },
}

export function sidebarIntegrationTabUpdate(
  provider: string,
  id: string,
  tab: WorkspaceTabState,
  maps: SidebarTeamMaps,
): WorkspaceTabState {
  const {
    grafanaInstancesByTeam,
    githubInstallationsByTeam,
    gitlabBindingsByTeam,
    gitlabNamespacesByTeam,
  } = maps

  if (provider === 'grafana') {
    const instance = grafanaInstancesByTeam[tab.scope.teamId]?.find((item) => item.id === id)

    if (!instance) return tab

    return {
      ...tab,
      scope: { kind: 'team', teamId: tab.scope.teamId },
      active: 'observability.dashboards',
      grafanaInstance: {
        id: instance.id,
        name: instance.name,
        url: instance.grafanaUrl,
      },
      dashboardTarget: null,
      traceDatasourceTarget: null,
      logDatasourceTarget: null,
      githubNav: DEFAULT_GITHUB_NAV,
      target: null,
      filter: '',
      count: 0,
      sshTerminal: null,
    }
  }
  if (provider === 'gitlab') {
    // id is either "<bindingId>" (fallback item) or
    // "<bindingId>:<namespaceFullPath>" (a flattened namespace).
    const [bindingId, ...nsParts] = id.split(':')
    const nsPath = nsParts.join(':')
    const binding = gitlabBindingsByTeam[tab.scope.teamId]?.find((b) => b.id === bindingId)
    const namespace = nsPath
      ? gitlabNamespacesByTeam[tab.scope.teamId]
          ?.find((entry) => entry.bindingId === bindingId)
          ?.namespaces.find((ns) => ns.fullPath === nsPath)
      : undefined
    const gitlabNav: GitlabNavState =
      binding && namespace ? { view: 'projects', binding, namespace } : DEFAULT_GITLAB_NAV

    return {
      ...tab,
      scope: { kind: 'team', teamId: tab.scope.teamId },
      active: 'team.repository',
      repoProvider: 'gitlab',
      gitlabNav,
      githubNav: DEFAULT_GITHUB_NAV,
      grafanaInstance: null,
      dashboardTarget: null,
      traceDatasourceTarget: null,
      logDatasourceTarget: null,
      target: null,
      filter: '',
      count: 0,
      sshTerminal: null,
    }
  }
  if (provider === 'github') {
    const installation = githubInstallationsByTeam[tab.scope.teamId]?.find(
      (item) => String(item.installationId) === id,
    )

    if (!installation) return tab

    return {
      ...tab,
      scope: { kind: 'team', teamId: tab.scope.teamId },
      active: 'team.repository',
      repoProvider: 'github',
      githubNav: { view: 'repos', installation },
      grafanaInstance: null,
      dashboardTarget: null,
      traceDatasourceTarget: null,
      logDatasourceTarget: null,
      target: null,
      filter: '',
      count: 0,
      sshTerminal: null,
    }
  }
  const place = CONNECTOR_PLACES[provider] ?? CONNECTOR_PLACES.zeabur
  // Compliance bindings are no connector parent, so their scope is spelled out.
  const next: { scope: Scope; active: string } =
    provider === 'secureframe' || provider === 'vanta'
      ? {
          scope: {
            kind: 'compliance-integration',
            teamId: tab.scope.teamId,
            provider,
            integrationId: id,
          },
          active: 'compliance.tests',
        }
      : {
          scope: connectorParentScope({ kind: place.kind, id }, tab.scope.teamId),
          active: place.active,
        }

  return {
    ...tab,
    scope: next.scope,
    active: next.active,
    target: null,
    dashboardTarget: null,
    traceDatasourceTarget: null,
    logDatasourceTarget: null,
    grafanaInstance: null,
    filter: '',
    count: 0,
    sshTerminal: null,
  }
}
