// Runtime imports stay extension-explicit and React-free so this module loads
// under plain `node --test` (mentionNavigation.test.ts).
import {
  activeKeyForDetailKind,
  detailKindFromUrlSegment,
  emptyNavigation,
  githubInstallationFromId,
  githubRepositoryFromPath,
  navigationFromAppPath,
  pathSegment,
} from '../lib/appRoutes.ts'
import { customResourceNavigationKey } from '../lib/customResourceNavigation.ts'
import { clusterScopeFromRoute } from '../lib/kubernetesClusterRoutes.ts'

import type { NavigationSnapshot } from '../lib/appRoutes.ts'
import type { MentionTarget } from '../lib/atlasLinkMention.ts'

export function navigationFromMentionTarget(target: MentionTarget): NavigationSnapshot | null {
  const teamScope = { kind: 'team' as const, teamId: target.teamId }

  switch (target.type) {
    case 'aws-account':
      return emptyNavigation({
        kind: 'aws-account',
        teamId: target.teamId,
        accountId: target.accountId,
      })
    case 'aws-vpc':
      return emptyNavigation(
        { kind: 'aws-account', teamId: target.teamId, accountId: target.accountId },
        'aws.vpcs',
        { filter: target.vpcId },
      )
    case 'aws-nacl':
      return emptyNavigation(
        { kind: 'aws-account', teamId: target.teamId, accountId: target.accountId },
        'aws.nacls',
        { filter: target.naclId },
      )
    case 'aws-ec2':
      return emptyNavigation(
        { kind: 'aws-account', teamId: target.teamId, accountId: target.accountId },
        'aws.ec2',
        { filter: target.instanceId },
      )
    case 'aws-lightsail':
      return emptyNavigation(
        { kind: 'aws-account', teamId: target.teamId, accountId: target.accountId },
        'aws.lightsail',
        { filter: target.name },
      )
    case 'aws-cfn':
      return emptyNavigation(
        { kind: 'aws-account', teamId: target.teamId, accountId: target.accountId },
        'aws.cloudformation',
        { filter: target.stackName },
      )
    case 'aws-ecs-cluster':
      return emptyNavigation({
        kind: 'aws-ecs-cluster',
        teamId: target.teamId,
        accountId: target.accountId,
        region: target.region,
        clusterName: target.clusterName,
        clusterArn: '',
      })
    case 'aws-s3': {
      const key = target.key.replace(/\/$/, '')
      const lastSlash = key.lastIndexOf('/')
      const objectPrefix = lastSlash >= 0 ? key.slice(0, lastSlash + 1) : ''
      const objectName = lastSlash >= 0 ? key.slice(lastSlash + 1) : key
      const prefix = target.kind === 'object' ? objectPrefix : target.key

      return emptyNavigation(
        { kind: 'aws-account', teamId: target.teamId, accountId: target.accountId },
        'aws.s3',
        {
          filter: target.kind === 'object' ? objectName : '',
          s3Detail: { bucket: target.bucket, region: '', prefix },
        },
      )
    }
    case 'gcp-project':
      return emptyNavigation({
        kind: 'gcp-project',
        teamId: target.teamId,
        projectId: target.projectId,
      })
    case 'gcp-vpc':
      return emptyNavigation(
        { kind: 'gcp-project', teamId: target.teamId, projectId: target.projectId },
        'gcp.vpcs',
        { filter: target.vpcId },
      )
    case 'gcp-firewall':
      return emptyNavigation(
        { kind: 'gcp-project', teamId: target.teamId, projectId: target.projectId },
        'gcp.firewalls',
        { filter: target.name },
      )
    case 'cloudflare-account':
      return emptyNavigation({
        kind: 'cloudflare-account',
        teamId: target.teamId,
        accountId: target.accountId,
      })
    case 'cloudflare-zone':
      return emptyNavigation({
        kind: 'cloudflare-zone',
        teamId: target.teamId,
        accountId: target.accountId,
        zoneId: target.zoneId,
        zoneName: target.zoneId,
      })
    case 'cloudflare-dns':
      return emptyNavigation(
        {
          kind: 'cloudflare-zone',
          teamId: target.teamId,
          accountId: target.accountId,
          zoneId: target.zoneId,
          zoneName: target.zoneId,
        },
        'cloudflare.dns',
        { filter: target.recordId },
      )
    case 'cluster': {
      const scope = clusterScopeFromRoute({
        teamId: target.teamId,
        provider: target.provider,
        connectionId: target.parentId,
        region: target.region,
        clusterId: target.clusterName,
      })

      return scope ? emptyNavigation(scope) : null
    }
    case 'k8s-resource': {
      const scope = clusterScopeFromRoute({
        teamId: target.teamId,
        provider: target.provider,
        connectionId: target.parentId,
        region: target.region,
        clusterId: target.clusterName,
      })

      if (!scope) return null

      if (target.apiVersion && target.plural && target.resourceKind) {
        return emptyNavigation(
          target.namespace === null ? scope : { ...scope, namespace: target.namespace },
          customResourceNavigationKey({
            apiVersion: target.apiVersion,
            kind: target.resourceKind,
            plural: target.plural,
            namespaced: target.namespace !== null,
          }),
          {
            target: {
              kind: 'CustomResource',
              namespace: target.namespace,
              name: target.name,
              apiVersion: target.apiVersion,
              plural: target.plural,
              resourceKind: target.resourceKind,
            },
          },
        )
      }

      const kind = detailKindFromUrlSegment(target.kind)

      if (!kind) return null

      return emptyNavigation(
        target.namespace === null ? scope : { ...scope, namespace: target.namespace },
        activeKeyForDetailKind(kind),
        { target: { kind, namespace: target.namespace, name: target.name } },
      )
    }
    case 'grafana-instance':
      return emptyNavigation(teamScope, 'observability.dashboards', {
        grafanaInstance: { id: target.instanceId, name: target.instanceId, url: '' },
      })
    case 'grafana-dashboard':
      return emptyNavigation(teamScope, 'observability.dashboards', {
        grafanaInstance: { id: target.instanceId, name: target.instanceId, url: '' },
        dashboardTarget: { uid: target.uid, title: target.uid },
      })
    case 'grafana-datasource':
      return emptyNavigation(teamScope, 'observability.datasources', {
        grafanaInstance: { id: target.instanceId, name: target.instanceId, url: '' },
        ...(target.traceExplorer
          ? { traceDatasourceTarget: { uid: target.uid, name: target.uid, type: 'tempo' } }
          : target.logExplorer
            ? { logDatasourceTarget: { uid: target.uid, name: target.uid, type: 'loki' } }
            : { filter: target.uid }),
      })
    case 'grafana-alert':
      return emptyNavigation(teamScope, 'observability.alerts', {
        grafanaInstance: { id: target.instanceId, name: target.instanceId, url: '' },
        filter: target.uid,
      })
    case 'monitoring-item':
      return emptyNavigation(teamScope, 'team.monitoring', {
        filter: target.resourceId,
      })
    case 'github-installation':
      return emptyNavigation(teamScope, 'team.repository', {
        githubNav: {
          view: 'repos',
          installation: githubInstallationFromId(target.installationId),
        },
      })
    case 'github-repo':
      return emptyNavigation(teamScope, 'team.repository', {
        githubNav: {
          view: 'repo',
          installation: githubInstallationFromId(target.installationId, target.owner),
          repo: githubRepositoryFromPath(target.owner, target.repo),
          tab: 'prs',
          prState: 'open',
        },
      })
    case 'github-pr': {
      const repoPath = `/teams/${pathSegment(target.teamId)}/repository/installations/${pathSegment(target.installationId)}/repos/${pathSegment(target.owner)}/${pathSegment(target.repo)}`
      const query = target.prState ? `?state=${target.prState}` : ''
      // The route table owns the PR page; a non-numeric segment is the list
      // searched for that text.
      const pullNavigation = /^\d+$/.test(target.number)
        ? navigationFromAppPath(`${repoPath}/pull-requests/${target.number}${query}`)
        : null

      return (
        pullNavigation ??
        emptyNavigation(teamScope, 'team.repository', {
          filter: target.number,
          githubNav: {
            view: 'repo',
            installation: githubInstallationFromId(target.installationId, target.owner),
            repo: githubRepositoryFromPath(target.owner, target.repo),
            tab: 'prs',
            prState: target.prState ?? 'all',
          },
        })
      )
    }
    case 'github-workflow-run':
      return emptyNavigation(teamScope, 'team.repository', {
        filter: target.runId,
        githubNav: {
          view: 'repo',
          installation: githubInstallationFromId(target.installationId, target.owner),
          repo: githubRepositoryFromPath(target.owner, target.repo),
          tab: 'actions',
          prState: 'open',
        },
      })
    case 'map':
    case 'design': {
      const section = target.type === 'map' ? 'architecture' : 'designs'

      const params =
        target.type === 'map'
          ? target.focus
          : target.approval
            ? { approval: target.approval }
            : undefined
      const search = params ? `?${new URLSearchParams(params).toString()}` : ''

      return navigationFromAppPath(
        `/teams/${pathSegment(target.teamId)}/${section}/${pathSegment(target.id)}${search}`,
      )
    }
    case 'plan':
      return emptyNavigation(teamScope, 'team.plans', { filter: target.planId })
    case 'agent-session':
      return emptyNavigation(teamScope, 'team.agent', { agentSessionId: target.sessionId })
    case 'deliverable':
      return navigationFromAppPath(
        `/teams/${pathSegment(target.teamId)}/projects/${pathSegment(target.projectId)}/deliverables/${pathSegment(target.deliverableId)}`,
      )
    default:
      return null
  }
}
