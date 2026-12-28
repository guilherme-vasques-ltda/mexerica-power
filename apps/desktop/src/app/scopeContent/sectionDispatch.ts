// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { LINEAR_PAGE_KEY } from '../../lib/linearNav'
import { DRIVE_NAV_ITEMS } from '../../lib/teamOverviewNav'
import { CAPY_CAPTAIN_PAGE } from '../../mexerica/bot-bridge/capy-page'
import { BERGA_TOWER_PAGE } from '../../mexerica/berga/page'
import { DEVICE_APPS_PAGE } from '../../mexerica/device-apps/page'
import { MAIL_PAGE } from '../../mexerica/mail/page'
import { MARKETPLACE_PAGE } from '../../mexerica/marketplace/page'
import { PERSONAL_NOTES_PAGE } from '../../mexerica/personal-notes/contract'
import { PERSONAL_PEOPLE_PAGE } from '../../mexerica/personal-people/contract'
import { RESOURCE_MONITOR_PAGE } from '../../mexerica/resource-monitor/contract'
import { SHARED_TASKS_PAGE } from '../../mexerica/shared-tasks/contract'
import { PERSONAL_TASKS_PAGE } from '../../mexerica/personal-tasks/contract'

import type { ScopeRenderContext } from './context'

export type ScopeSectionKey =
  | 'sshTerminal'
  | 'teamPages'
  | 'teamToolPages'
  | 'awsCompute'
  | 'awsObservability'
  | 'awsIamStorage'
  | 'gcp'
  | 'cloudflare'
  | 'providerAccount'
  | 'integration'
  | 'clusterGate'
  | 'clusterWorkload'
  | 'clusterResource'
  | 'clusterStorage'

const TEAM_TOOL_ACTIVE_KEYS = new Set([
  'team.home',
  'team.schedule',
  PERSONAL_TASKS_PAGE,
  'team.plugins',
  DEVICE_APPS_PAGE,
  MARKETPLACE_PAGE,
  'team.integrations',
  'team.accounts',
  'team.projects',
  BERGA_TOWER_PAGE,
  SHARED_TASKS_PAGE,
  PERSONAL_PEOPLE_PAGE,
  PERSONAL_NOTES_PAGE,
  MAIL_PAGE,
  RESOURCE_MONITOR_PAGE,
  CAPY_CAPTAIN_PAGE,
  ...DRIVE_NAV_ITEMS.map((item) => item.key),
  'team.files',
  'team.artifact',
  'team.terminal',
  'team.desktop',
  'team.browser',
  'team.members',
  'team.archived-chats',
  'team.inbox',
  'team.plans',
  'team.audit',
  'team.dashboards',
  'team.architecture',
  'team.designs',
  'team.monitoring',
])

const AWS_COMPUTE_KEYS = new Set([
  'aws.vpcs',
  'aws.nacls',
  'aws.ecs',
  'aws.ec2',
  'aws.lightsail',
  'aws.cloudformation',
])

const AWS_OBSERVABILITY_KEYS = new Set([
  'aws.lambda',
  'aws.cloudwatch-alarms',
  'aws.cloudwatch-metrics',
  'aws.cloudwatch',
])

const PROVIDER_ACCOUNT_KINDS = new Set([
  'linode-account',
  'hetzner-account',
  'tencent-account',
  'aliyun-account',
  'volcengine-account',
])

const INTEGRATION_SCOPE_KINDS = new Set([
  'betterstack-integration',
  'uptime-kuma-instance',
  'compliance-integration',
  'tailscale-client',
  'zeabur-provider',
  'aws-ecs-cluster',
])

const CLUSTER_WORKLOAD_KEYS = new Set([
  'cluster.overview',
  'cluster.events',
  'cluster.nodes',
  'workloads.deployments',
  'workloads.replicasets',
  'workloads.statefulsets',
  'workloads.daemonsets',
  'workloads.jobs',
  'workloads.cronjobs',
  'helm.releases',
])

const CLUSTER_RESOURCE_KEYS = new Set([
  'networking.services',
  'networking.network-policies',
  'networking.ingresses',
  'networking.endpoint-slices',
  'config.configmaps',
  'config.secrets',
  'access.service-accounts',
  'access.roles',
  'access.role-bindings',
  'access.cluster-roles',
  'access.cluster-role-bindings',
])

function selectClusterSectionKey(ctx: ScopeRenderContext): ScopeSectionKey {
  if (
    !ctx.kubeconfigContext ||
    ctx.clusterAccess.state === 'denied' ||
    ctx.clusterAccess.state === 'unreachable' ||
    ctx.clusterAccess.state === 'checking' ||
    Boolean(ctx.target)
  ) {
    return 'clusterGate'
  }
  if (CLUSTER_WORKLOAD_KEYS.has(ctx.active)) return 'clusterWorkload'
  if (CLUSTER_RESOURCE_KEYS.has(ctx.active)) return 'clusterResource'

  return 'clusterStorage'
}

export function selectScopeSectionKey(ctx: ScopeRenderContext): ScopeSectionKey | null {
  const { scope, active } = ctx

  if (ctx.sshTerminal) return 'sshTerminal'

  if (
    scope.kind === 'database-connection' ||
    active === 'team.observability' ||
    (scope.kind === 'team' && (active === 'team.repository' || active === LINEAR_PAGE_KEY)) ||
    active === 'observability.dashboards' ||
    active === 'observability.alerts' ||
    active === 'observability.datasources'
  ) {
    return 'teamPages'
  }

  if (scope.kind === 'team' && TEAM_TOOL_ACTIVE_KEYS.has(active)) return 'teamToolPages'
  if (
    scope.kind === 'azure-subscription' ||
    (scope.kind === 'aws-account' && AWS_COMPUTE_KEYS.has(active))
  ) {
    return 'awsCompute'
  }
  if (scope.kind === 'aws-account' && AWS_OBSERVABILITY_KEYS.has(active)) return 'awsObservability'
  if (scope.kind === 'aws-account') return 'awsIamStorage'
  if (scope.kind === 'gcp-project') return 'gcp'
  if (scope.kind === 'cloudflare-account' || scope.kind === 'cloudflare-zone') return 'cloudflare'
  if (PROVIDER_ACCOUNT_KINDS.has(scope.kind)) return 'providerAccount'
  if (INTEGRATION_SCOPE_KINDS.has(scope.kind)) return 'integration'
  if (scope.kind === 'cluster') return selectClusterSectionKey(ctx)

  return null
}
